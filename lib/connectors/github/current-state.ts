import { z } from "zod";
import { githubRaw } from "./http";
import { GitHubRequestBudget } from "./rate-limit";

/**
 * Repository current-state reads (docs/20 §9.2).
 *
 * The connector previously implemented exactly four endpoints and could not
 * resolve a ref, list a tree, or read a file at any revision, so no current-state
 * verification was possible in principle. These three capabilities are the whole
 * of Step 9. The engine-level predicates that consume them are Step 10 and are
 * deliberately not here.
 *
 * Security constraints applied by this module (docs/20 §9.3):
 * - File content never leaves this process. Nothing here sends it anywhere.
 * - File content is never returned in a serializable shape: `FileContent`
 *   redacts itself on `toJSON`, so an accidental write to a snapshot or a log
 *   cannot capture it.
 * - Content reads are bounded before decoding, and a file too large to examine
 *   is reported as such rather than silently examined in part.
 */

/** A commit resolved from a ref, plus the tree that ref points at. */
export interface ResolvedRef {
  sha: string;
  treeSha: string | null;
}

const ResolvedRefSchema = z.object({
  sha: z.string().min(1),
  commit: z.object({ tree: z.object({ sha: z.string().min(1) }).optional() }).optional(),
});

/** One entry of a recursive tree listing. */
export interface TreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size: number | null;
}

const TreeEntrySchema = z.object({
  path: z.string().min(1),
  type: z.enum(["blob", "tree", "commit"]).catch("blob"),
  sha: z.string().min(1),
  size: z.number().nullable().optional(),
});

const TreeResponseSchema = z.object({
  sha: z.string().min(1),
  truncated: z.boolean().optional(),
  tree: z.array(z.unknown()),
});

/** A tree the API reported as complete. */
export interface CompleteTree {
  state: "complete";
  treeSha: string;
  entries: TreeEntry[];
  /** True when the entry list came from cache after a `304 Not Modified`. */
  fromCache: boolean;
}

export type RepositoryTree = CompleteTree;

/** Cache lifetime. A pass is short; a stale tree would resolve against a lie. */
const TREE_CACHE_TTL_MS = 60_000;
/** Guard against a pathological response exhausting memory before we cap reads. */
const MAX_TREE_ENTRIES = 100_000;

interface CachedTree {
  treeSha: string;
  entries: TreeEntry[];
  etag: string | null;
  fetchedAt: number;
}

const treeCache = new Map<string, CachedTree>();

function cacheKey(repo: { owner: string; repo: string }, ref: string): string {
  return `${repo.owner}/${repo.repo}@${ref}`;
}

/**
 * Drop the in-process tree cache.
 *
 * Exposed for tests, which must not inherit a previous case's tree, and for
 * long-lived processes that want to reclaim memory between passes.
 */
export function clearCurrentStateCache(): void {
  treeCache.clear();
}

/** Test seam: observe the cache without exposing its contents. */
export function currentStateCacheSize(): number {
  return treeCache.size;
}

export interface CurrentStateReadOptions {
  budget?: GitHubRequestBudget;
  now?: () => number;
  /** Skip the cache entirely. */
  fresh?: boolean;
}

/**
 * Ask GitHub which branch the repository considers its default.
 *
 * `GET /repos/{owner}/{repo}` is the only endpoint in the whole connector that
 * reports this. Veben had no way to learn it before: `projects` stores no branch
 * (docs/20 step 11 investigation), `commits.branch` is a hardcoded constant, and
 * `snapshots.commitSha` is written from a Vercel production deployment, which can
 * and does come from a branch the project never meant to track. Reading
 * `default_branch` from GitHub itself is the only ref here that is defined by the
 * repository rather than inferred by Veben.
 *
 * An unreadable answer is an error, never a fallback. A caller that cannot learn
 * the default branch must report "unknown state" rather than substitute some
 * other ref and call it current.
 */
const RepoMetadataSchema = z.object({
  default_branch: z.string().min(1).optional(),
});

export async function resolveDefaultBranch(
  accessToken: string,
  repo: { owner: string; repo: string },
  options: CurrentStateReadOptions = {},
): Promise<string> {
  const budget = options.budget;
  budget?.assertAllowed();
  budget?.charge();

  let raw = await githubRaw(`/repos/${repo.owner}/${repo.repo}`, accessToken);
  while (raw.rateLimited) {
    if (!budget) throw new Error("GitHub rate limit response cannot be retried without a budget.");
    await budget.absorbRateLimited(raw.headers);
    budget.assertAllowed();
    budget.charge();
    raw = await githubRaw(`/repos/${repo.owner}/${repo.repo}`, accessToken);
  }

  budget?.observe(raw.headers);
  if (!raw.ok) throw new Error("GitHub returned a repository response Veben could not read.");

  const parsed = RepoMetadataSchema.safeParse(await raw.response.json().catch(() => null));
  if (!parsed.success || !parsed.data.default_branch) {
    throw new Error("GitHub did not report a default branch for this repository.");
  }
  return parsed.data.default_branch;
}

/** One branch head, as GitHub reports it. */
export interface RepositoryBranch {
  name: string;
  /** The commit the branch head points at. */
  sha: string;
}

const BranchListEntrySchema = z.object({
  name: z.string().min(1),
  commit: z.object({ sha: z.string().min(1) }),
});

/**
 * The branches a repository currently has, and whether that list is the whole list.
 *
 * `complete: false` is the important half. GitHub paginates this endpoint, and a
 * repository with more branches than the budget allowed us to page through has
 * *not* been described by the names that did come back. A caller that treats a
 * partial list as the whole repository concludes "no other branch exists" from
 * branches it never saw, which is the same false-clean shape as a truncated
 * tree: it is reported as `inconclusive` upstream rather than acted on.
 */
export interface BranchListing {
  branches: RepositoryBranch[];
  complete: boolean;
  /** Why the list is partial, when it is. Safe to store and to show. */
  detail: string | null;
}

/** Branches per request. GitHub's maximum for this endpoint. */
const BRANCHES_PER_PAGE = 100;
/**
 * How many pages of branches one pass will read.
 *
 * A repository with more branches than this is described as partial rather than
 * scanned exhaustively, because the alternative is an unbounded number of GitHub
 * requests per capture (docs/20 §3.1). One page already covers 100 branches, so
 * this is generous for the repositories this product is used on and still a
 * hard stop.
 *
 * Exported because a caller that budgets its own requests has to know how many
 * the listing can cost, and a budget that does not account for it starves the
 * reads that follow.
 */
export const MAX_BRANCH_PAGES = 3;

/**
 * List the repository's branches, in GitHub's order, with a completeness flag.
 *
 * This is the discovery step that lets Foundation evaluate the repository rather
 * than one branch of it. It is deliberately a *listing*: it costs one request per
 * hundred branches and no ref resolution, so a pass can see the shape of the
 * repository before deciding which branch states it can afford to read.
 *
 * Auth, rate limits, budgets, and the `304`-free plain read are all the
 * connector's existing behaviour, unchanged. An unreadable answer is an error,
 * never an empty list: "we could not see the branches" and "this repository has
 * no branches" are different facts and only the first one is ever true here.
 */
export async function listRepositoryBranches(
  accessToken: string,
  repo: { owner: string; repo: string },
  options: CurrentStateReadOptions = {},
): Promise<BranchListing> {
  const budget = options.budget;
  const branches: RepositoryBranch[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_BRANCH_PAGES; page++) {
    let raw: Awaited<ReturnType<typeof githubRaw>>;
    try {
      budget?.assertAllowed();
      budget?.charge();
    } catch {
      return {
        branches,
        complete: false,
        detail: "Reading the branch list exhausted this pass's GitHub budget.",
      };
    }

    try {
      raw = await githubRaw(
        `/repos/${repo.owner}/${repo.repo}/branches?per_page=${BRANCHES_PER_PAGE}&page=${page}`,
        accessToken,
      );
      while (raw.rateLimited) {
        if (!budget) {
          return { branches, complete: false, detail: "GitHub rate limited the branch list." };
        }
        try {
          await budget.absorbRateLimited(raw.headers);
          budget.assertAllowed();
          budget.charge();
        } catch {
          return { branches, complete: false, detail: "GitHub rate limited the branch list." };
        }
        raw = await githubRaw(
          `/repos/${repo.owner}/${repo.repo}/branches?per_page=${BRANCHES_PER_PAGE}&page=${page}`,
          accessToken,
        );
      }
    } catch {
      return { branches, complete: false, detail: "The branch list could not be read." };
    }

    budget?.observe(raw.headers);
    if (!raw.ok) {
      return { branches, complete: false, detail: "GitHub returned a branch list Veben could not read." };
    }

    const parsed = z.array(BranchListEntrySchema).safeParse(
      await raw.response.json().catch(() => null),
    );
    if (!parsed.success) {
      return { branches, complete: false, detail: "GitHub returned a branch list Veben could not read." };
    }

    for (const entry of parsed.data) {
      // A branch name is a path segment in the next request, so an unexpected
      // shape is skipped rather than re-encoded into a URL that could escape
      // the repository it is meant to describe.
      if (!/^[\w.\-/]+$/.test(entry.name)) continue;
      if (seen.has(entry.name)) continue;
      seen.add(entry.name);
      branches.push({ name: entry.name, sha: entry.commit.sha });
    }

    // A short page is the last page. This is the only signal that the listing
    // is finished, and it is why a full final page deliberately reports
    // `complete: false`: GitHub may have more that we were not allowed to ask
    // for, and claiming otherwise would be the lie this whole module avoids.
    if (parsed.data.length < BRANCHES_PER_PAGE) {
      return { branches, complete: true, detail: null };
    }
  }

  return {
    branches,
    complete: false,
    detail: `The repository has more branches than the ${MAX_BRANCH_PAGES * BRANCHES_PER_PAGE}-branch limit this pass will read, so its branch list is partial.`,
  };
}

/**
 * How the verification commit relates to the commit a violation was detected at.
 *
 * The distinction that matters is only one: did the verified state *contain* the
 * breach? `descendant` and `same` did; `not_descendant` did not. A commit that
 * predates the detection can be perfectly clean and must still never be read as a
 * resolution, because it describes a moment before the rule was broken - it says
 * nothing about whether the breach was ever fixed.
 */
export type AncestryRelation = "descendant" | "same" | "not_descendant" | "unknown";

export interface AncestryResult {
  relation: AncestryRelation;
  /** The merge base GitHub reported, so a reviewer can re-check the comparison. */
  mergeBase: string | null;
  /** Why the relation is `unknown`, when it is. Safe to store and to show. */
  detail: string | null;
}

const CompareResponseSchema = z.object({
  status: z.enum(["diverged", "ahead", "behind", "identical"]),
  merge_base_commit: z.object({ sha: z.string().min(1) }).optional(),
});

/**
 * Ask GitHub whether `descendant` contains `ancestor`.
 *
 * Uses `GET /repos/{owner}/{repo}/compare/{ancestor}...{descendant}`, whose
 * `status` is GitHub's own statement about that ordering: `ahead` (the second ref
 * has the first in its history), `identical`, `diverged` (neither contains the
 * other) and `behind` (the first ref has the second in its history - the exact
 * shape of the confirmed false clean, where the verification commit predates the
 * detection commit).
 *
 * `unknown` is a first-class answer, not an error to be papered over. A
 * rate-limited, unreadable or absent comparison means the ordering could not be
 * established, and the caller's only safe response is to decline to decide.
 */
export async function compareCommitAncestry(
  accessToken: string,
  repo: { owner: string; repo: string },
  ancestor: string,
  descendant: string,
  options: CurrentStateReadOptions = {},
): Promise<AncestryResult> {
  // The same commit is trivially its own ancestor, and asking GitHub would spend
  // a request to learn what a string comparison already proves.
  if (ancestor === descendant) {
    return { relation: "same", mergeBase: descendant, detail: null };
  }

  const budget = options.budget;
  const path =
    `/repos/${repo.owner}/${repo.repo}/compare/` +
    `${encodeURIComponent(ancestor)}...${encodeURIComponent(descendant)}`;

  try {
    budget?.assertAllowed();
    budget?.charge();
  } catch {
    return { relation: "unknown", mergeBase: null, detail: "The commit comparison exhausted the pass's GitHub budget." };
  }

  let raw: Awaited<ReturnType<typeof githubRaw>>;
  try {
    raw = await githubRaw(path, accessToken);
    while (raw.rateLimited) {
      if (!budget) {
        return { relation: "unknown", mergeBase: null, detail: "GitHub rate limited the commit comparison." };
      }
      try {
        await budget.absorbRateLimited(raw.headers);
        budget.assertAllowed();
        budget.charge();
        raw = await githubRaw(path, accessToken);
      } catch {
        return { relation: "unknown", mergeBase: null, detail: "GitHub rate limited the commit comparison." };
      }
    }
  } catch {
    return { relation: "unknown", mergeBase: null, detail: "The commit comparison could not be read." };
  }

  budget?.observe(raw.headers);
  if (!raw.ok) {
    // A 404 here means the comparison endpoint refused the range - typically a
    // commit that is gone or never existed. Unverifiable, so unknown.
    return {
      relation: "unknown",
      mergeBase: null,
      detail: "GitHub could not compare these commits, so their order is unestablished.",
    };
  }

  const parsed = CompareResponseSchema.safeParse(await raw.response.json().catch(() => null));
  if (!parsed.success) {
    return { relation: "unknown", mergeBase: null, detail: "GitHub returned a comparison Veben could not read." };
  }

  const mergeBase = parsed.data.merge_base_commit?.sha ?? null;
  switch (parsed.data.status) {
    case "identical":
      return { relation: "same", mergeBase, detail: null };
    case "ahead":
      return { relation: "descendant", mergeBase, detail: null };
    // `behind` and `diverged` are both refusals: in either case the verification
    // commit does not contain the detection commit, so it cannot describe a
    // repository state in which this violation existed.
    case "behind":
    case "diverged":
      return {
        relation: "not_descendant",
        mergeBase,
        detail:
          parsed.data.status === "behind"
            ? "The verification commit predates the commit that introduced this violation."
            : "The verification commit is on a different history from the commit that introduced this violation.",
      };
  }
}

/**
 * Resolve a ref (branch, tag or sha) to the commit it currently points at.
 *
 * This is the only way the Foundation work learns what "now" means for a
 * repository: the default branch can change, and pinning a stored ref name at
 * inspection time would verify a state the project no longer has.
 */
export async function resolveRefToCommit(
  accessToken: string,
  repo: { owner: string; repo: string },
  ref: string,
  options: CurrentStateReadOptions = {},
): Promise<ResolvedRef> {
  const budget = options.budget;
  budget?.assertAllowed();
  budget?.charge();

  let raw = await githubRaw(
    `/repos/${repo.owner}/${repo.repo}/commits/${encodeURIComponent(ref)}`,
    accessToken,
  );

  while (raw.rateLimited) {
    if (!budget) throw new Error("GitHub rate limit response cannot be retried without a budget.");
    await budget.absorbRateLimited(raw.headers);
    budget.assertAllowed();
    budget.charge();
    raw = await githubRaw(
      `/repos/${repo.owner}/${repo.repo}/commits/${encodeURIComponent(ref)}`,
      accessToken,
    );
  }

  budget?.observe(raw.headers);
  if (!raw.ok) throw new Error("GitHub returned a commit response Veben could not read.");

  const parsed = ResolvedRefSchema.safeParse(await raw.response.json().catch(() => null));
  if (!parsed.success) {
    throw new Error("GitHub returned a commit response Veben could not read.");
  }
  return { sha: parsed.data.sha, treeSha: parsed.data.commit?.tree?.sha ?? null };
}

/**
 * List a repository tree recursively, using a conditional request so an
 * unchanged repository costs one `304` instead of a full tree walk.
 *
 * A truncated tree is **unknown**, not clean (docs/20 §9.2). `truncated: true`
 * means GitHub stopped enumerating, so paths past that point were never seen.
 * The caller must not conclude a rule is satisfied from the entries it did get;
 * `engine/foundation-current-state.ts` turns this into `inconclusive`.
 */
export async function fetchRepositoryTree(
  accessToken: string,
  repo: { owner: string; repo: string },
  treeRef: string,
  options: CurrentStateReadOptions = {},
): Promise<RepositoryTree> {
  const now = options.now ?? (() => Date.now());
  const key = cacheKey(repo, treeRef);
  const cached = options.fresh ? undefined : treeCache.get(key);
  if (cached && now() - cached.fetchedAt < TREE_CACHE_TTL_MS) {
    // A cached tree is still revalidated with one conditional request. Skipping
    // it entirely would serve state the repository has since changed, which is
    // the same class of lie the truncation rule guards against.
    const conditional = await requestTree(accessToken, repo, treeRef, cached.etag, options);
    if (conditional.kind === "not_modified") {
      return { state: "complete", treeSha: cached.treeSha, entries: cached.entries, fromCache: true };
    }
    treeCache.set(key, { ...conditional.tree, etag: conditional.etag, fetchedAt: now() });
    return { state: "complete", ...conditional.tree, fromCache: false };
  }

  const fresh = await requestTree(accessToken, repo, treeRef, null, options);
  if (fresh.kind === "not_modified") {
    // Only reachable with an ETag we chose to keep on an expired entry; treat
    // it as unknown rather than inventing entries we do not have.
    throw new Error("GitHub answered a tree request with 304 but no cached tree is available.");
  }
  treeCache.set(key, { ...fresh.tree, etag: fresh.etag, fetchedAt: now() });
  return { state: "complete", ...fresh.tree, fromCache: false };
}

type TreeResult =
  | { kind: "tree"; tree: { treeSha: string; entries: TreeEntry[] }; etag: string | null }
  | { kind: "not_modified" };

async function requestTree(
  accessToken: string,
  repo: { owner: string; repo: string },
  treeRef: string,
  etag: string | null,
  options: CurrentStateReadOptions,
): Promise<TreeResult> {
  const budget = options.budget;
  const path = `/repos/${repo.owner}/${repo.repo}/git/trees/${encodeURIComponent(treeRef)}?recursive=1`;
  const headers = etag ? { "If-None-Match": etag } : undefined;

  budget?.assertAllowed();
  budget?.charge();

  let raw = await githubRaw(path, accessToken, { headers });
  while (raw.rateLimited) {
    if (!budget) throw new Error("GitHub rate limit response cannot be retried without a budget.");
    await budget.absorbRateLimited(raw.headers);
    budget.assertAllowed();
    budget.charge();
    raw = await githubRaw(path, accessToken, { headers });
  }

  budget?.observe(raw.headers);

  if (raw.notModified) return { kind: "not_modified" };

  const etagHeader = raw.headers.get("etag");
  const body = await raw.response.json().catch(() => null);
  const parsed = TreeResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error("GitHub returned a tree response Veben could not read.");
  }
  if (parsed.data.truncated === true) {
    throw new TruncatedTreeError(parsed.data.sha);
  }

  const entries = parsed.data.tree
    .map((raw) => TreeEntrySchema.safeParse(raw))
    .filter((r): r is { success: true; data: TreeEntry } => r.success)
    .map((r) => ({ path: r.data.path, type: r.data.type, sha: r.data.sha, size: r.data.size ?? null }))
    .slice(0, MAX_TREE_ENTRIES);

  if (entries.length < parsed.data.tree.length) {
    throw new TruncatedTreeError(parsed.data.sha);
  }

  // The ETag GitHub sent is the validator we should re-present. If it sent
  // none, the tree sha is an equally valid one and a stronger one: this endpoint
  // is content-addressed, so a given sha can never yield a different listing.
  // That is why the fallback cannot mask a change the way a cache key would.
  const validator = etagHeader ?? `"${parsed.data.sha}"`;

  return { kind: "tree", tree: { treeSha: parsed.data.sha, entries }, etag: validator };
}

/**
 * Raised when GitHub stopped enumerating the tree.
 *
 * This is deliberately an error, not a `truncated: false` tree: a caller that
 * forgets to check a flag would then treat unseen paths as absent, which is the
 * false-clean signal docs/20 was written to eliminate.
 */
export class TruncatedTreeError extends Error {
  readonly treeSha: string;

  constructor(treeSha: string) {
    super("GitHub truncated the repository tree listing; the state is unknown.");
    this.name = "TruncatedTreeError";
    this.treeSha = treeSha;
  }
}

export function isTruncatedTree(err: unknown): err is TruncatedTreeError {
  return err instanceof TruncatedTreeError;
}

/** Hard cap on a single decoded file. Larger files are never partially evaluated. */
export const MAX_CONTENT_BYTES = 256 * 1024;

export type FileReadState =
  | "ok"
  | "not_found"
  | "too_large"
  | "not_readable"
  | "budget_exhausted"
  | "rate_limited";

export interface FileReadResult {
  state: FileReadState;
  path: string;
  content: FileContent | null;
  /** Why the read did not produce content, when it did not. */
  reason: string | null;
}

/**
 * File content held in memory only.
 *
 * `toJSON` deliberately yields a redacted summary. Any path that serializes this
 * for storage, logging, or a model request — the three things docs/20 §9.3
 * forbids — silently persists the path and byte count and never the bytes.
 */
export class FileContent {
  readonly path: string;
  readonly byteLength: number;
  readonly sha: string | null;
  /** The bytes. Never enumerable as data, never serializable. */
  readonly text: string;

  constructor(path: string, text: string, sha: string | null) {
    this.path = path;
    this.text = text;
    this.byteLength = Buffer.byteLength(text, "utf8");
    this.sha = sha;
  }

  toJSON(): { path: string; byteLength: number; sha: string | null; redacted: true } {
    return { path: this.path, byteLength: this.byteLength, sha: this.sha, redacted: true };
  }

  toString(): string {
    return `[FileContent ${this.path} ${this.byteLength}b redacted]`;
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return this.toString();
  }
}

const ContentsResponseSchema = z.object({
  type: z.string().optional(),
  encoding: z.string().optional(),
  size: z.number().nullable().optional(),
  sha: z.string().nullable().optional(),
  content: z.string().nullable().optional(),
  path: z.string().optional(),
});

/**
 * Read one enumerated candidate file at a commit, bounded.
 *
 * The `contents` endpoint returns base64 JSON, so a file that is too large is
 * detected from the `size` GitHub reports and refused before decoding, rather
 * than being decoded and then truncated. A refusal is a *result*, not a
 * failure: it means the state is unknown, and the caller must say so.
 */
export async function readFileAtRef(
  accessToken: string,
  repo: { owner: string; repo: string },
  path: string,
  ref: string,
  options: CurrentStateReadOptions & { maxBytes?: number } = {},
): Promise<FileReadResult> {
  const maxBytes = options.maxBytes ?? MAX_CONTENT_BYTES;
  const budget = options.budget;

  const denied = (reason: string, state: FileReadState): FileReadResult => ({
    state,
    path,
    content: null,
    reason,
  });

  if (budget) {
    try {
      budget.assertAllowed();
    } catch {
      return denied("This pass exhausted its GitHub read budget.", "budget_exhausted");
    }
  }
  budget?.charge();

  const encoded = path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `/repos/${repo.owner}/${repo.repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`;

  let raw = await githubRaw(url, accessToken);
  while (raw.rateLimited) {
    if (!budget) throw new Error("GitHub rate limit response cannot be retried without a budget.");
    try {
      await budget.absorbRateLimited(raw.headers);
    } catch {
      return denied("GitHub rate limited this read.", "rate_limited");
    }
    raw = await githubRaw(url, accessToken);
  }

  budget?.observe(raw.headers);

  if (raw.notFound) return denied("The file does not exist at this commit.", "not_found");
  if (!raw.ok) return denied("GitHub returned a contents response Veben could not read.", "not_readable");

  const parsed = ContentsResponseSchema.safeParse(await raw.response.json().catch(() => null));
  if (!parsed.success) {
    return denied("GitHub returned a contents response Veben could not read.", "not_readable");
  }
  const body = parsed.data;

  if (body.type === "dir" || body.type === "submodule") {
    return denied("The path is not a readable file.", "not_readable");
  }
  if (body.size !== null && body.size !== undefined && body.size > maxBytes) {
    return denied(
      `The file is ${body.size} bytes, above the ${maxBytes}-byte read bound.`,
      "too_large",
    );
  }
  if (body.encoding !== "base64" || typeof body.content !== "string") {
    return denied("GitHub returned the file in a form Veben will not decode.", "not_readable");
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(body.content.replace(/\s/g, ""), "base64");
  } catch {
    return denied("GitHub returned content that did not decode.", "not_readable");
  }
  if (bytes.byteLength > maxBytes) {
    return denied(
      `The decoded file is ${bytes.byteLength} bytes, above the ${maxBytes}-byte read bound.`,
      "too_large",
    );
  }

  const text = bytes.toString("utf8");
  if (text.includes("�")) {
    return denied("The file is not valid UTF-8 text.", "not_readable");
  }

  return {
    state: "ok",
    path,
    content: new FileContent(path, text, body.sha ?? null),
    reason: null,
  };
}
