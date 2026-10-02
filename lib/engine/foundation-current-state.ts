import {
  fetchRepositoryTree,
  FileContent,
  isTruncatedTree,
  readFileAtRef,
  resolveRefToCommit,
  MAX_CONTENT_BYTES,
  type FileReadResult,
  type RepositoryTree,
  type TreeEntry,
} from "@/lib/connectors/github/current-state";
import { GitHubRequestBudget, isRateLimited } from "@/lib/connectors/github/rate-limit";

/**
 * One current-state verification pass (docs/20 §9.2, Step 9).
 *
 * This module owns the *mechanism* only: one tree walk shared by every rule in
 * the pass, bounded content reads, and a budget that turns into `inconclusive`
 * rather than into a clean or a violated verdict. The per-intent predicates that
 * decide whether a given path matters are Step 10 and are supplied by the
 * caller, so this file never guesses what a rule means.
 *
 * The single most important behaviour here: when the state is unknown, the
 * reader says so. A truncated tree, an exhausted budget, a rate limit, a file
 * that is too large to read, and a path GitHub will not decode all resolve to
 * `inconclusive`. None of them may become "no candidate found".
 */

export const DEFAULT_MAX_CONTENT_READS = 20;
/** One tree walk plus the per-pass content-read cap, plus a small margin. */
export const DEFAULT_MAX_REQUESTS = DEFAULT_MAX_CONTENT_READS + 4;
/**
 * Upper bound on the paths one predicate will reason about. Real repositories
 * stay well under it; a repository that exceeds it yields `inconclusive` rather
 * than a verdict computed from a prefix of its own tree.
 */
export const MAX_PREDICATE_PATHS = 20_000;

export type PassStatus = "ready" | "inconclusive";

/**
 * Identity of one file's content within a pass: the commit it was read at, and its
 * path.
 *
 * The commit is what makes reuse sound rather than convenient. Content at a commit
 * is immutable, so two rules asking for `my-test/.env` at the same branch head are
 * asking for the same bytes and must not pay for them twice. A path on its own is
 * not an identity in a repository-wide pass: `main/my-test/.env` and
 * `backup/my-test/.env` are different files at different commits, and reusing one
 * for the other would report a breach on a branch that does not have it. Keying on
 * the commit also handles the reverse case correctly - two branch names GitHub
 * resolves to the same head genuinely are the same content and may share.
 *
 * The separator is a character that cannot appear in a Git commit sha, so no path
 * can be mistaken for part of the sha or for another key.
 */
export function contentEvidenceKey(commitSha: string, path: string): string {
  return `${commitSha}|${path}`;
}

export interface InconclusiveCause {
  /** Machine-readable, stable, safe to store. */
  code:
    | "tree_truncated"
    | "rate_limited"
    | "request_budget_exhausted"
    | "candidate_unreadable"
    | "tree_unavailable"
    | "ref_unresolved";
  detail: string;
}

export interface CurrentStatePassOptions {
  accessToken: string;
  repo: { owner: string; repo: string };
  ref: string;
  /**
   * The commit `ref` already resolves to, when the caller has it in hand.
   *
   * Repository-wide evaluation learns every branch head's commit from the branch
   * listing, so resolving each of them again would spend one request per branch to
   * learn a fact already held. Supplied, it is used directly.
   *
   * It is a claim about the ref, not a decision: the tree is still fetched and
   * still checked for truncation, and a supplied commit that cannot be read still
   * produces `inconclusive`. Accepting it cannot make an incomplete state look
   * complete, it only avoids asking GitHub the same question twice.
   */
  knownCommitSha?: string;
  maxContentReads?: number;
  /** Hard cap on total GitHub requests for the pass. */
  maxRequests?: number;
  maxContentBytes?: number;
  /**
   * The pass's file-content evidence, shared by every reader in it.
   *
   * One repository-wide pass opens one reader per branch and both halves of a
   * capture read all of them, so evidence that is not shared is paid for once per
   * rule that needs it. Keyed by `contentEvidenceKey`, which carries the commit,
   * so sharing can never answer a question about one branch with another branch's
   * content.
   *
   * `openRepositoryStatePass` creates one for the pass. It is not a cross-capture
   * cache: the map is owned by the pass that created it and is unreachable
   * afterwards, so a cached answer can never outlive the commit it was read at.
   */
  contentEvidence?: Map<string, FileReadResult>;
  /** Skip the shared tree cache. */
  fresh?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class CurrentStateReader {
  private commitSha: string | null = null;
  private treeSha: string | null = null;
  private tree: RepositoryTree | null = null;
  private readonly causes: InconclusiveCause[] = [];
  private failed = false;
  private contentReads = 0;
  /** Every `readCandidate` call, whether or not it reached GitHub. */
  private readRequests = 0;

  /**
   * Content already fetched in this pass, keyed by `contentEvidenceKey`.
   *
   * ## Why this exists
   *
   * `contentReads` and the shared request budget were both charged once per
   * `readCandidate` call, and several Foundation rules legitimately need the *same*
   * file: every credential-family rule reads the same credential candidates, so a
   * repository with `my-test/.env` and `my-test/server.key` spent eight content
   * reads on four rules to learn two facts. On a pass with several branches that
   * exhausted the per-branch cap and then the shared budget, and the rules evaluated
   * after the exhaustion came back `insufficient` purely because of where they sat
   * in the rule order (docs/14 entry 95). Reusing the evidence removes the repeated
   * spend rather than raising the ceiling.
   *
   * ## What is cached, and what is not
   *
   * Every outcome is cached, not just the successful ones. A file that was too
   * large, absent, or unreadable gives the same answer to the next rule that asks
   * for it, so replaying that answer is both correct and the point: a repeated
   * failure must not be re-paid for, and it must keep reporting the same failure
   * rather than turning into a read that happened to succeed later.
   *
   * Only `budget_exhausted` and `rate_limited` are not cached. Neither is a fact
   * about the file - both are a statement about the moment the read was attempted -
   * so a later rule must be free to try again and succeed. Caching either would
   * convert a transient condition into a permanent one.
   *
   * ## Lifetime
   *
   * One reader, one pass. It is never shared across captures, so a cached answer
   * can never outlive the commit it was read at, and no invalidation is needed.
   */
  private readonly contentEvidence: Map<string, FileReadResult>;

  readonly ref: string;

  private readonly repo: { owner: string; repo: string };
  private readonly accessToken: string;
  private readonly budget: GitHubRequestBudget;
  private readonly maxContentReads: number;
  private readonly maxContentBytes: number;
  private readonly open: CurrentStatePassOptions;

  constructor(options: CurrentStatePassOptions, budget: GitHubRequestBudget) {
    this.open = options;
    this.repo = options.repo;
    this.accessToken = options.accessToken;
    this.budget = budget;
    this.ref = options.ref;
    this.maxContentReads = options.maxContentReads ?? DEFAULT_MAX_CONTENT_READS;
    this.maxContentBytes = options.maxContentBytes ?? MAX_CONTENT_BYTES;
    // A standalone reader owns its evidence. A pass that reads several branches
    // supplies one map for all of them, so a file fetched for one rule is fetched
    // once for the pass rather than once per rule.
    this.contentEvidence = options.contentEvidence ?? new Map<string, FileReadResult>();
  }

  /**
   * Load the ref and its tree. Called once by `openCurrentStatePass`; separate
   * from the constructor so a reader can exist before anything is known about
   * the repository, which is what makes "unknown" a first-class state.
   */
  async load(): Promise<void> {
    let resolved: { sha: string; treeSha: string | null };
    if (this.open.knownCommitSha) {
      resolved = { sha: this.open.knownCommitSha, treeSha: null };
    } else {
      try {
        resolved = await resolveRefToCommit(this.accessToken, this.repo, this.ref, {
          budget: this.budget,
          now: this.open.now,
        });
      } catch (err) {
        this.markInconclusive({
          code: isRateLimited(err) ? "rate_limited" : "ref_unresolved",
          detail: isRateLimited(err)
            ? "GitHub rate limit stopped the ref lookup."
            : "The ref could not be resolved to a commit.",
        });
        return;
      }
    }

    this.commitSha = resolved.sha;

    try {
      const tree = await fetchRepositoryTree(
        this.accessToken,
        this.repo,
        resolved.treeSha ?? resolved.sha,
        { budget: this.budget, fresh: this.open.fresh, now: this.open.now },
      );
      this.tree = tree;
      this.treeSha = tree.treeSha;
    } catch (err) {
      this.markInconclusive({
        code: isTruncatedTree(err)
          ? "tree_truncated"
          : isRateLimited(err)
            ? "rate_limited"
            : "tree_unavailable",
        detail: isTruncatedTree(err)
          ? "GitHub truncated the tree listing, so paths were never enumerated."
          : isRateLimited(err)
            ? "GitHub rate limit stopped the tree read."
            : "The repository tree could not be read.",
      });
    }
  }

  /** The commit the ref pointed at, once resolved. */
  get resolvedCommit(): string | null {
    return this.commitSha;
  }

  /** The tree actually read, which is the commit's tree and not the ref name. */
  get resolvedTree(): string | null {
    return this.treeSha;
  }

  /** `inconclusive` as soon as anything in the pass was unknown. */
  get status(): PassStatus {
    return this.failed ? "inconclusive" : "ready";
  }

  get inconclusiveCauses(): readonly InconclusiveCause[] {
    return this.causes;
  }

  /** Requests charged to this pass, for the caller's diagnostics. */
  get requestsUsed(): number {
    return this.budget.requests;
  }

  get contentReadsUsed(): number {
    return this.contentReads;
  }

  /**
   * Distinct files fetched so far, and how many reads the rules actually asked for.
   *
   * `reads` is the count of `readCandidate` calls and `fetches` the count of
   * GitHub requests they caused. They are equal only when no evidence was reused,
   * and the gap between them is the reuse this pass performed.
   */
  get contentEvidenceStats(): { reads: number; fetches: number; cached: number } {
    return { reads: this.readRequests, fetches: this.contentReads, cached: this.readRequests - this.contentReads };
  }

  /** Cached outcomes for one commit+path, for tests and diagnostics. Never content. */
  cachedContentFor(commitSha: string, path: string): FileReadResult | undefined {
    return this.contentEvidence.get(contentEvidenceKey(commitSha, path));
  }

  private markInconclusive(cause: InconclusiveCause): void {
    this.failed = true;
    if (!this.causes.some((c) => c.code === cause.code)) this.causes.push(cause);
  }

  /**
   * List candidate paths for one rule.
   *
   * Returns `null` — never `[]` — when the tree is incomplete, because an empty
   * list is a claim that nothing matched and an incomplete tree cannot support
   * that claim. Callers must branch on `null` before treating a result as
   * evidence of compliance.
   */
  listPaths(filter: (entry: TreeEntry) => boolean, limit = 50): string[] | null {
    if (this.failed || this.tree === null) return null;
    const matches: string[] = [];
    for (const entry of this.tree.entries) {
      if (entry.type !== "blob") continue;
      if (!filter(entry)) continue;
      matches.push(entry.path);
      if (matches.length >= limit) break;
    }
    return matches;
  }

  /** Every blob path in the tree, for diagnostics and rule matching. */
  allPaths(limit = 200): string[] | null {
    return this.listPaths(() => true, limit);
  }

  /**
   * Every blob path, and whether that list is the whole tree.
   *
   * A predicate must not read a capped list and conclude "nothing matches",
   * because a path past the cap is invisible and the conclusion would be a
   * false clean. `complete: false` means the cap bound, and the caller has to
   * report inconclusive rather than satisfied.
   */
  scanAllPaths(max = MAX_PREDICATE_PATHS): { paths: string[]; complete: boolean } {
    if (this.failed || this.tree === null) return { paths: [], complete: false };
    const paths: string[] = [];
    let complete = true;
    for (const entry of this.tree.entries) {
      if (entry.type !== "blob") continue;
      if (paths.length >= max) {
        complete = false;
        break;
      }
      paths.push(entry.path);
    }
    return { paths, complete };
  }

  /**
   * Read one candidate file. Content stays in this object and is never
   * persisted; see `FileContent.toJSON`.
   */
  async readText(path: string): Promise<FileContent | null> {
    const result = await this.readCandidate(path);
    return result.state === "ok" ? result.content : null;
  }

  /**
   * Read one candidate file and return the full outcome, so a caller can tell
   * "absent" from "not readable" from "we ran out of budget". Only `state: "ok"`
   * supports a clean verdict.
   */
  async readCandidate(path: string): Promise<FileReadResult> {
    this.readRequests += 1;
    if (this.failed) {
      return { state: "budget_exhausted", path, content: null, reason: "This pass is inconclusive." };
    }
    if (this.commitSha === null) {
      return { state: "not_readable", path, content: null, reason: "The ref did not resolve." };
    }

    // Reuse before spending anything. The key carries the commit, so a path read
    // for one branch can never answer for another branch, and the reuse is checked
    // before the cap and before the budget is charged - that ordering is what stops
    // an already-answered question from consuming an allowance.
    const key = contentEvidenceKey(this.commitSha, path);
    const alreadyRead = this.contentEvidence.get(key);
    if (alreadyRead) return alreadyRead;

    if (this.contentReads >= this.maxContentReads) {
      // The per-pass cap. Reporting inconclusive here is the whole point: a pass
      // that silently stopped reading would look identical to a clean repo.
      this.markInconclusive({
        code: "request_budget_exhausted",
        detail: `Reached the per-pass cap of ${this.maxContentReads} content reads.`,
      });
      return {
        state: "budget_exhausted",
        path,
        content: null,
        reason: `Reached the per-pass cap of ${this.maxContentReads} content reads.`,
      };
    }

    this.contentReads += 1;
    let result: FileReadResult;
    try {
      result = await readFileAtRef(this.accessToken, this.repo, path, this.commitSha, {
        budget: this.budget,
        maxBytes: this.maxContentBytes,
      });
    } catch (err) {
      // A transport or provider failure (5xx, DNS, a thrown ApiError) is a
      // failed read, not a clean one. Converting it to a result keeps the pass's
      // contract: every failure mode is reportable as `inconclusive`, and none of
      // them can be mistaken for a file that was read and found to be fine.
      result = {
        state: "not_readable",
        path,
        content: null,
        reason: err instanceof Error ? err.message : "The file could not be read.",
      };
      // Cached like any other outcome: the next rule that needs this file should
      // learn it was unreadable rather than pay for the same failure again.
      this.contentEvidence.set(key, result);
      return result;
    }

    if (result.state === "budget_exhausted" || result.state === "rate_limited") {
      this.markInconclusive({
        code: result.state === "rate_limited" ? "rate_limited" : "request_budget_exhausted",
        detail: result.reason ?? "The read was stopped by the GitHub budget.",
      });
      // Deliberately not cached. Both describe the moment of the attempt rather
      // than the file, so a later rule must be free to try again and succeed.
    } else {
      // `ok`, `not_found`, `too_large` and `not_readable` are all answers about
      // this file at this commit, and they are replayed as they were observed so
      // that reuse can never soften a failure into an absence of one.
      this.contentEvidence.set(key, result);
      if (result.state === "not_readable" || result.state === "too_large") {
        // We could not establish this file's content. The pass is no longer able to
        // support a `satisfied` for a content family, but the reason is recorded so
        // the difference between "clean" and "unreadable" survives.
        this.markInconclusive({
          code: "candidate_unreadable",
          detail: `A candidate file could not be read: ${result.reason ?? result.state}.`,
        });
      }
    }
    return result;
  }
}

/**
 * Open a current-state pass: resolve the ref, load one tree, and return a
 * reader that every rule in the pass can share.
 *
 * The pass never throws for an unknown repository state. A ref that cannot be
 * resolved, a truncated tree and a rate limit all produce a reader whose status
 * is `inconclusive` with a stored cause, because "we could not tell" must be
 * reportable rather than an exception the caller has to remember to catch.
 */
export async function openCurrentStatePass(
  options: CurrentStatePassOptions,
): Promise<CurrentStateReader> {
  const maxContentReads = options.maxContentReads ?? DEFAULT_MAX_CONTENT_READS;
  const budget = new GitHubRequestBudget({
    maxRequests: options.maxRequests ?? maxContentReads + 4,
    sleep: options.sleep,
    now: options.now,
  });
  const reader = new CurrentStateReader(options, budget);
  await reader.load();
  return reader;
}

/**
 * Open a current-state pass on a budget the caller already owns.
 *
 * Repository-wide evaluation opens one reader per branch, and those readers have
 * to share a single allowance: a per-branch budget would make the total cost of
 * a pass scale with the branch count, which is the unbounded spend this module
 * exists to prevent. Sharing means the last branch examined can be the one that
 * exhausts the budget, and that is reported as `inconclusive` exactly like any
 * other exhaustion - the branch that runs out is unknown, not clean.
 */
export async function openCurrentStatePassWithBudget(
  options: CurrentStatePassOptions,
  budget: GitHubRequestBudget,
): Promise<CurrentStateReader> {
  const reader = new CurrentStateReader(options, budget);
  await reader.load();
  return reader;
}
