import {
  listRepositoryBranches,
  type BranchListing,
  type FileReadResult,
} from "@/lib/connectors/github/current-state";

export { MAX_BRANCH_PAGES } from "@/lib/connectors/github/current-state";
import { GitHubRequestBudget } from "@/lib/connectors/github/rate-limit";
import {
  evaluateCurrentState,
  resolveRuleFamily,
  type CurrentStateEvaluation,
} from "./foundation-predicates";
import {
  CurrentStateReader,
  DEFAULT_MAX_CONTENT_READS,
  openCurrentStatePassWithBudget,
  type CurrentStatePassOptions,
  type InconclusiveCause,
  type PassStatus,
} from "./foundation-current-state";

/**
 * Repository-wide current-state evaluation (docs/20 §9.2, repository scope).
 *
 * Foundation originally verified one ref: the repository's default branch. That is
 * a real gap, and it is the gap this module exists to close. A rule breached on
 * `feature/security-fix` and never merged was invisible, because the branch that
 * carried the breach was never read, and the default branch's clean tree was
 * treated as the repository's state. The repository is the thing the project
 * tracks, so the repository is the thing that gets evaluated.
 *
 * ## The rule this module implements
 *
 * A violation may be resolved only when the forbidden condition is absent from
 * *every* branch state the project currently has. That is a stronger claim than
 * the single-branch check, not a weaker one, and the difference is exactly where
 * the previous behaviour was unsafe:
 *
 * - One branch clean, another branch breaching -> `violated`. The breach exists
 *   in the repository, so the cycle stays open.
 * - Every branch read completely, none breaching -> `satisfied`.
 * - Any branch that exists but could not be read completely -> `inconclusive`.
 *   "We could not look everywhere" is never "there is nothing wrong".
 *
 * The third case is the whole point of the design, and it is why a partial branch
 * listing is treated as unread rather than as a short repository. A pass that saw
 * 8 of 40 branches and found nothing has established *nothing* about the other 32.
 *
 * ## What this is not
 *
 * This is not a second connector, a second scan, or a second pass. It is the same
 * connectors, the same predicates, and the same evidence, applied to more than one
 * branch head and then reduced. Detection and resolution remain one pass over one
 * moment in time, and the per-branch verdicts are stored in the same proof.
 *
 * ## Cost
 *
 * Branches are the new unit of cost, so the pass is bounded twice over: the
 * branch *listing* stops at `MAX_BRANCH_PAGES` pages, and the branch *states* that
 * will be read stop at `MAX_BRANCH_STATES`. Both bounds report as incomplete
 * rather than as a clean result. All branch readers share one request budget, so
 * the total is bounded no matter how many branches are discovered.
 */

export const MAX_BRANCH_STATES = 12;

/**
 * The floor for what one branch state may spend on content reads.
 *
 * One, because a branch that may read nothing is not a bounded pass but a blind
 * one: every content-backed family on it would report `cannot_decide` for a
 * reason that has nothing to do with the repository.
 */
export const MIN_PER_BRANCH_CONTENT_READS = 1;

/**
 * Content reads per branch state, after dividing the pass-wide allowance.
 *
 * The floor is 4 rather than the arithmetic share (`20 / 12` = 1) because the
 * division was the bug, not the solution. See `branchContentReadPool`.
 */
export const PER_BRANCH_CONTENT_READS = Math.max(
  4,
  Math.floor(DEFAULT_MAX_CONTENT_READS / MAX_BRANCH_STATES),
);

/**
 * The per-branch content allowance for a reader that serves both halves.
 *
 * The content-read counter lives on the branch reader, not on the pass, and it is
 * **shared across every rule evaluated against that branch**. So a reader used by
 * detection and then by resolution has one counter for both, and the single-half
 * share would let detection spend it all and leave resolution nothing to decide
 * with - an exhausted content budget on a branch that does hold a candidate file
 * is `cannot_decide`, which is safe but silently loses a resolvable cycle.
 *
 * Doubled once, because the reader serves exactly two halves. It is not doubled
 * per rule: the counter is already shared across rules, so that would be
 * unbounded work dressed up as a budget.
 */
export const SHARED_PASS_CONTENT_READS_PER_BRANCH = PER_BRANCH_CONTENT_READS * 2;

/**
 * The most content reads any one branch state of a pass may spend.
 *
 * The shared share, because a branch that serves two halves is the more expensive
 * one, and a pass that funds less than this is under-funding the branches it is
 * about to read. This is a ceiling on the *per-branch* allowance, not on the
 * pass: the pass-wide ceiling is `MAX_PASS_CONTENT_READS` in
 * `foundation-budget.ts`, and the two are deliberately different numbers.
 */
export const MAX_PER_BRANCH_CONTENT_READS = SHARED_PASS_CONTENT_READS_PER_BRANCH;

/**
 * The content reads a pass may spend in total, for `branchCount` branch states
 * that each have `perBranch` of their own.
 *
 * ## Why the total is derived rather than fixed
 *
 * This is the term the budget used to get wrong, and the shape of the mistake is
 * worth keeping in writing because the arithmetic looks reasonable on its own.
 *
 * The pass-wide content allowance was `DEFAULT_MAX_CONTENT_READS` - 20 - doubled
 * to 40 for a shared pass. The per-branch allowance was derived from a *different*
 * number, `PER_BRANCH_CONTENT_READS` = 4, and then doubled to 8 for the same
 * shared pass. Neither figure consulted the other, so the pass could spend up to
 * `MAX_BRANCH_STATES` × 8 = **96** content reads against a funded 40, and up to
 * 12 × 4 = **48** against a funded 20.
 *
 * A deficit of that size does not degrade gracefully, it starves a *specific set
 * of branches*: the budget is spent in listing order, so roughly the first five
 * branches read their candidates and every branch after them returns
 * `budget_exhausted`. Those branches come back `inconclusive`, detection records
 * `insufficient`, and the cause is indistinguishable from a repository that is
 * genuinely too large - so a real `.env` on `feature/security-fix` was reported
 * as "we could not tell", and the exhaustion was self-inflicted rather than a
 * property of the repository.
 *
 * A per-branch allowance and a pass-wide allowance are two views of one number.
 * This function is where the pass-wide one is computed from the per-branch one,
 * so the budget and the readers are derived from the same fact and cannot drift
 * apart again.
 */
export function branchContentReadPool(branchCount: number, perBranch: number): number {
  return Math.max(0, Math.floor(branchCount)) * Math.max(0, Math.floor(perBranch));
}

/**
 * The per-branch content allowance a pass of `branchCount` branches can afford
 * out of a funded pool of `pool` requests, without exceeding `requested`.
 *
 * The pass hands every branch the same allowance, so the sum is
 * `branchCount * result` and that sum is guaranteed to be at most `pool`. This is
 * what makes "no branch starves" a property of the arithmetic rather than a hope:
 * a reader can only report `budget_exhausted` when the *pool* ran out, and the
 * pool is sized from the branch cap in `foundation-budget.ts`.
 *
 * `requested` is the ceiling, not the answer. A caller that knows its own content
 * budget (tests force exhaustion with it deliberately) must not have it inflated,
 * and a caller that asks for more than the pool can carry is reduced rather than
 * allowed to overrun it.
 *
 * When `pool` was derived from `branchCount * requested`, the division is exact
 * and this returns `requested` unchanged. The clamp only bites when a caller
 * supplies a pool smaller than its own request, which is the case worth logging.
 */
export function contentReadsPerBranch(
  pool: number,
  branchCount: number,
  requested: number,
): number {
  if (branchCount <= 0) return Math.max(0, Math.floor(requested));
  const affordable = Math.floor(Math.max(0, pool) / branchCount);
  return Math.max(0, Math.min(Math.floor(requested), affordable));
}

export type RepositoryInconclusiveCode =
  | InconclusiveCause["code"]
  | "branch_list_incomplete"
  | "branch_states_incomplete"
  | "branch_list_unreadable"
  | "default_branch_missing";

export interface RepositoryInconclusiveCause {
  code: RepositoryInconclusiveCode;
  detail: string;
}

/** One branch, read to a tree. */
export interface BranchState {
  name: string;
  /** The commit this branch head pointed at when the branch list was read. */
  sha: string;
  isDefault: boolean;
  reader: CurrentStateReader;
}

/**
 * The repository as a set of branch states, with a verdict per rule.
 *
 * `status` is the weakest branch's status, and `causes` carries every branch's
 * reasons. A caller that needs "did we cover everything" reads `status`; a caller
 * that needs to explain the gap reads `causes`.
 */
export class RepositoryStateReader {
  readonly branches: BranchState[];
  /** The repository default branch, resolved by GitHub at pass time. */
  readonly defaultBranch: string;
  /** Whether the branch list was the whole branch list. */
  readonly listingComplete: boolean;
  /** Whether every branch in that list was read. */
  readonly coverageComplete: boolean;
  /** Branches discovered but deliberately not read, because the cap was reached. */
  readonly branchesSkipped: string[];

  private readonly causes: RepositoryInconclusiveCause[] = [];
  private readonly coverageCausesInternal: RepositoryInconclusiveCause[];
  private readonly budget: GitHubRequestBudget;

  constructor(input: {
    branches: BranchState[];
    defaultBranch: string;
    listing: BranchListing;
    causes: RepositoryInconclusiveCause[];
    /**
     * Gaps in the repository itself, as opposed to in one branch's read.
     *
     * Kept apart from `causes` because the two have different consequences. An
     * unreadable *branch* is already visible to `evaluate`, which sees that
     * branch's verdict come back unknown and merges it. A gap in the *branch
     * list* is not: no unread branch exists to return an unknown, so the branches
     * that were read can all come back satisfied and the pass would resolve a
     * repository it never finished describing. That is the fail-open this split
     * exists to prevent, so `evaluate` consults these directly.
     */
    coverageCauses: RepositoryInconclusiveCause[];
    branchesSkipped: string[];
    budget: GitHubRequestBudget;
  }) {
    this.branches = input.branches;
    this.defaultBranch = input.defaultBranch;
    this.listingComplete = input.listing.complete;
    this.branchesSkipped = input.branchesSkipped;
    this.budget = input.budget;
    this.causes = input.causes;
    this.coverageCausesInternal = input.coverageCauses;
    this.coverageComplete =
      input.listing.complete && input.branchesSkipped.length === 0 && input.causes.length === 0;
  }

  get status(): PassStatus {
    return this.causes.length > 0 ? "inconclusive" : "ready";
  }

  get inconclusiveCauses(): readonly RepositoryInconclusiveCause[] {
    return this.causes;
  }

  /**
   * Gaps in the repository itself: a listing that did not finish, branches past
   * the per-pass cap, or a default branch GitHub named but did not list.
   *
   * Public because detection needs to explain an undecided verdict with a code
   * an operator can act on. `evaluate` already applies these internally; a
   * caller that reduces per-branch results has to apply them itself, and this is
   * where it reads them from rather than re-deriving them.
   */
  get coverageCauses(): readonly RepositoryInconclusiveCause[] {
    return this.coverageCausesInternal;
  }

  get requestsUsed(): number {
    return this.budget.requests;
  }

  /**
   * The budget every branch reader of this pass spends from.
   *
   * Exposed so a second stage of the same capture can charge its own requests
   * here rather than opening a pass of its own. Resolution's ancestry comparison
   * is the request that needs it: a comparison answered from a different budget
   * would be able to succeed after the shared one had already decided the
   * repository was unreadable, which is the exact split-brain a shared pass
   * exists to prevent.
   */
  get requestBudget(): GitHubRequestBudget {
    return this.budget;
  }

  /**
   * Content reads summed across the branches read, for the pass log.
   *
   * A sum rather than a max on purpose: this is the cost the pass actually paid,
   * and a proof that understates the reads a decision was based on is the exact
   * lie the "we looked and found nothing" guard exists to prevent.
   */
  get contentReadsUsed(): number {
    return this.branches.reduce((total, branch) => total + branch.reader.contentReadsUsed, 0);
  }

  /**
   * The default branch's reader, or `null` when it was not read.
   *
   * No fallback to "the first branch read", deliberately. A fallback here is
   * what let a pass store a proof whose `ref` named the default branch while its
   * `verifiedCommit` and `verifiedTree` came from some other branch: the proof
   * said one thing and the tree said another, and nothing downstream could tell.
   * The repository's authoritative state is the default branch's state, so when
   * that branch was not read there is no primary state to report and the answer
   * is `null`. The caller already treats `null` as "no proof", which is the
   * correct outcome.
   */
  get primaryReader(): CurrentStateReader | null {
    return this.branches.find((branch) => branch.isDefault)?.reader ?? null;
  }

  /**
   * Decide one rule against each branch separately, without merging.
   *
   * `evaluate` collapses the branches into one verdict per intent, and that
   * collapse is weakest-wins: an unreadable branch produces an unknown that
   * outranks a breach found on another branch. That is the right answer for
   * resolution, which must not close a cycle while part of the repository is
   * unread.
   *
   * It is the wrong answer for detection, and the same collapse would reintroduce
   * the bug this work exists to fix. A breach on `feature/security-fix` that was
   * read, alongside an unreadable `main`, merges to an unknown, and detection
   * would report `insufficient` - which leaves any existing row alone and opens
   * no row at all. The breach was found; an unreadable branch elsewhere does not
   * un-find it.
   *
   * So detection reads the branches individually and applies its own rule: any
   * breach is reported, and coverage only ever downgrades a claim of absence.
   */
  async evaluateEachBranch(
    rule: string,
  ): Promise<{ branch: BranchState; evaluations: CurrentStateEvaluation[] }[]> {
    const out: { branch: BranchState; evaluations: CurrentStateEvaluation[] }[] = [];
    for (const branch of this.branches) {
      try {
        out.push({ branch, evaluations: await evaluateCurrentState(rule, branch.reader) });
      } catch {
        // A predicate that throws is contained here as an unknown for that
        // branch, which is what it is: the branch was not decided. It is not a
        // clean branch, and letting it escape would fail the whole rule - and
        // with it every other branch that *did* answer.
        out.push({ branch, evaluations: [predicateFailure(rule)] });
      }
    }
    return out;
  }

  /**
   * Decide one rule against every branch that was read.
   *
   * Returns one merged evaluation per intent, so the shape a caller already
   * consumes for a single branch is unchanged. Merging is weakest-wins within an
   * intent: a breach on any branch is a breach of the rule, and an unreadable
   * branch on any branch is an unknown for the rule.
   */
  async evaluate(rule: string): Promise<CurrentStateEvaluation[]> {
    if (this.branches.length === 0) {
      return [
        {
          family: "ai_semantic",
          verdict: "inconclusive",
          summary: "No branch state was read, so the repository's current state is unknown.",
          matchedFiles: [],
          examinedCandidates: 0,
          unknownBecause: "branch_list_unreadable",
        },
      ];
    }

    const perBranch: CurrentStateEvaluation[][] = [];
    for (const branch of this.branches) {
      perBranch.push(await evaluateCurrentState(rule, branch.reader));
    }

    const merged = mergeBranchEvaluations(perBranch);
    if (merged !== null) return this.applyCoverageGap(merged);

    // The branches did not return the same intent count, which can only happen
    // when one of them could not be read and returned a single unknown. The
    // honest answer is the unknown, so it is reported instead of a merged verdict
    // built from a comparison that was never valid.
    return [
      {
        family: "ai_semantic",
        verdict: "inconclusive",
        summary:
          "The branches could not be compared consistently, so this rule's repository state is unknown.",
        matchedFiles: [],
        examinedCandidates: 0,
        unknownBecause: "branch_states_incomplete",
      },
    ];
  }

  /**
   * Downgrade a clean verdict when the repository was not fully described.
   *
   * This is the whole fail-open, in one place. `merged` can be `satisfied` for
   * every intent while the pass still does not know the repository's state,
   * because the branches it *did* read are clean and the ones it never got to
   * exist only in a gap: a branch list GitHub paginated away, branches past the
   * per-pass cap, or a default branch that GitHub named but did not list. In
   * each of those the branches read are clean, so nothing in `merged` is wrong -
   * it is just an answer to a narrower question than the one being asked, and
   * `would_resolve` would store it as though it answered the wider one.
   *
   * The downgrade is deliberately one-directional. A `violated` verdict stays
   * violated: a breach found on a branch that *was* read is a fact about the
   * repository regardless of what the unread branches hold, and downgrading it
   * would replace a real finding with an unknown. Only the claim of absence
   * needs the full repository behind it, because absence is the claim that
   * cannot be made from a subset.
   */
  private applyCoverageGap(merged: CurrentStateEvaluation[]): CurrentStateEvaluation[] {
    if (this.coverageCausesInternal.length === 0) return merged;

    const gap = this.coverageCausesInternal[0];
    return merged.map((evaluation) =>
      evaluation.verdict === "satisfied"
        ? {
            ...evaluation,
            verdict: "inconclusive",
            summary: `${evaluation.summary} The repository could not be fully described (${gap.code}), so the absence of a breach is not established across all of it.`,
            unknownBecause: gap.code,
          }
        : evaluation,
    );
  }

  /**
   * The paths the pass examined, for the proof's "what was looked at" count.
   *
   * The largest branch's path count, because the rule is only resolved when every
   * branch satisfied it, and the honest statement of how much was examined is the
   * biggest complete tree that took part. Each branch's own count is kept per
   * branch in the proof, so nothing is hidden by summarising.
   */
  pathsExamined(): number {
    return this.branches.reduce(
      (most, branch) => Math.max(most, branch.reader.scanAllPaths().paths.length),
      0,
    );
  }
}

/**
 * Merge per-branch verdicts for one rule, or `null` when they cannot be merged.
 *
 * Merging by index assumes each branch parsed the rule into the same intents,
 * which holds whenever every branch was read: the intents come from the rule text,
 * not from the tree. It does not hold when a branch was not read, because an
 * unread branch returns one unknown rather than a verdict per intent - and that
 * is precisely the case the `null` return exists for.
 */
/**
 * The unknown a branch reports when its predicate threw.
 *
 * Credential-free like every other summary: the rule text is safe to echo (the
 * project wrote it) and nothing about the repository or the failure is.
 */
function predicateFailure(rule: string): CurrentStateEvaluation {
  return {
    family: resolveRuleFamily(rule),
    verdict: "inconclusive",
    summary: `The evaluation of this rule could not be completed on this branch, so its state here is unknown.`,
    matchedFiles: [],
    examinedCandidates: 0,
    unknownBecause: "predicate_failed",
  };
}

function mergeBranchEvaluations(
  perBranch: CurrentStateEvaluation[][],
): CurrentStateEvaluation[] | null {
  const first = perBranch[0];
  if (first === undefined) return null;
  const width = first.length;
  if (perBranch.some((branch) => branch.length !== width)) return null;

  const merged: CurrentStateEvaluation[] = [];
  for (let index = 0; index < width; index++) {
    const group = perBranch.map((branch) => branch[index]);
    const ineligibleEval = group.find((e) => e.ineligible);
    if (ineligibleEval) {
      merged.push({ ...ineligibleEval });
      continue;
    }
    const unknown = group.find((e) => e.verdict === "inconclusive");
    if (unknown) {
      merged.push({
        ...unknown,
        summary: `${unknown.summary} (repository-wide across ${perBranch.length} branch state(s))`,
        examinedCandidates: group.reduce((total, e) => total + e.examinedCandidates, 0),
      });
      continue;
    }
    const breached = group.filter((e) => e.verdict === "violated");
    if (breached.length > 0) {
      merged.push({
        ...breached[0],
        summary: `${breached.map((e) => e.summary).join(" ")} (present on ${breached.length} of ${perBranch.length} branch state(s))`,
        matchedFiles: [...new Set(breached.flatMap((e) => e.matchedFiles))],
        examinedCandidates: group.reduce((total, e) => total + e.examinedCandidates, 0),
      });
      continue;
    }
    merged.push({
      ...group[0],
      summary: `${group.map((e) => e.summary).join(" ")} (repository-wide across ${perBranch.length} branch state(s))`,
      examinedCandidates: group.reduce((total, e) => total + e.examinedCandidates, 0),
    });
  }
  return merged;
}

export interface RepositoryStatePassOptions
  extends Omit<CurrentStatePassOptions, "ref" | "knownCommitSha" | "maxRequests"> {
  /** The repository default branch, already resolved by the caller. */
  defaultBranch: string;
  maxBranches?: number;
  /**
   * Content reads this pass may spend across all of its branches.
   *
   * The budget's content term, handed here so the per-branch share is *derived*
   * from the money the pass actually has rather than assumed to be there. Omitted
   * by a caller that opened its own budget without publishing the term; the pass
   * then funds each branch `MAX_PER_BRANCH_CONTENT_READS` of its own, which is
   * the safe direction to be wrong in only when the caller sized its budget from
   * `foundation-budget.ts` - and `branchContentReadPool` is what makes that true.
   *
   * Never larger than what the readers will spend in aggregate, because the
   * per-branch allowance is divided out of it: `contentReadsPerBranch` guarantees
   * `branches * perBranch <= pool`.
   */
  contentReadPool?: number;
}

/**
 * Open a repository-wide current-state pass.
 *
 * The caller supplies the default branch because resolving it is the pass's
 * authority question, not a side effect: a pass that guessed the default branch
 * would verify a branch the repository does not consider primary, which is the
 * original defect one level down.
 *
 * The listing is read first and read cheaply, so the pass knows the shape of the
 * repository before spending anything on branch states. Branch heads come from
 * the listing, so no per-branch ref resolution is needed. Every reader shares one
 * budget, which is what keeps a repository with many branches from costing many
 * times a single-branch pass.
 *
 * The pass never throws for an unknown repository state. An unreadable listing, a
 * partial listing, an exhausted budget and an unreadable branch all come back as
 * causes on a reader, because "we could not tell" has to be reportable.
 */
export async function openRepositoryStatePass(
  options: RepositoryStatePassOptions,
  budget: GitHubRequestBudget,
): Promise<RepositoryStateReader> {
  const maxBranches = options.maxBranches ?? MAX_BRANCH_STATES;
  const causes: RepositoryInconclusiveCause[] = [];
  // Gaps in the repository's own description, as opposed to one branch's read.
  // These are what make a clean verdict unsafe, so they are tracked apart from
  // the per-branch causes and handed to the reader as `coverageCauses`.
  const coverageCauses: RepositoryInconclusiveCause[] = [];

  const listing = await listRepositoryBranches(options.accessToken, options.repo, {
    budget,
    now: options.now,
  });
  if (listing.branches.length === 0) {
    const cause = {
      code: "branch_list_unreadable" as const,
      detail: listing.detail ?? "No branch state could be discovered for this repository.",
    };
    causes.push(cause);
    coverageCauses.push(cause);
  } else if (!listing.complete) {
    const cause = {
      code: "branch_list_incomplete" as const,
      detail:
        listing.detail ?? "The branch list is partial, so the repository was not fully described.",
    };
    causes.push(cause);
    coverageCauses.push(cause);
  }

  // GitHub named a default branch and then did not list it. That is either a
  // listing Veben cannot trust or a repository whose primary branch is hidden, and
  // both mean the same thing here: the branch the repository considers primary is
  // not among the states that were read. The pass must not resolve on that, and
  // it must not quietly verify a different branch while labelling the proof with
  // the default branch's name.
  if (
    listing.branches.length > 0 &&
    !listing.branches.some((branch) => branch.name === options.defaultBranch)
  ) {
    causes.push({
      code: "default_branch_missing",
      detail: `GitHub reported "${options.defaultBranch}" as the default branch, but the branch list did not include it, so the repository's primary branch was not read.`,
    });
    coverageCauses.push({
      code: "default_branch_missing",
      detail: `The repository's default branch "${options.defaultBranch}" was not among the branch states read.`,
    });
  }

  // The default branch is read first and always. If the cap is reached, the
  // branches that go unread are the ones that cannot affect the default branch's
  // verdict, and naming them in the cause is what lets a reviewer see that the
  // gap is real and specific rather than a vague "something was too large".
  const ordered = orderBranches(listing.branches, options.defaultBranch);
  const selected = ordered.slice(0, maxBranches);
  const skipped = ordered.slice(maxBranches).map((branch) => branch.name);
  if (skipped.length > 0) {
    const cause = {
      code: "branch_states_incomplete" as const,
      detail: `${skipped.length} branch state(s) were not read because this pass reads at most ${maxBranches}: ${skipped.slice(0, 10).join(", ")}${skipped.length > 10 ? ", ..." : ""}.`,
    };
    causes.push(cause);
    coverageCauses.push(cause);
  }

  const branches: BranchState[] = [];
  // One evidence map for the whole pass, handed to every branch reader. The key
  // carries the commit each reader resolved to, so this cannot serve one branch's
  // content for another; what it removes is the same file being fetched again for
  // the next rule that needs it (docs/14 entry 95).
  const contentEvidence = new Map<string, FileReadResult>();

  // The per-branch share, derived from the pool the budget funded.
  //
  // A caller-supplied cap wins as the *ceiling*: tests use it to force exhaustion
  // deliberately, and a caller that knows its own content-read budget should not
  // have it silently divided by a branch count it cannot see. What it does not do
  // is set the answer on its own - dividing the funded pool across the branches
  // that will actually be read is what keeps `branches * perBranch` inside the
  // budget, which is the invariant the previous fixed constant broke.
  const requestedPerBranch = options.maxContentReads ?? PER_BRANCH_CONTENT_READS;
  const pool = options.contentReadPool ?? branchContentReadPool(selected.length, MAX_PER_BRANCH_CONTENT_READS);
  const perBranchContentReads = contentReadsPerBranch(pool, selected.length, requestedPerBranch);

  if (selected.length > 0 && perBranchContentReads < requestedPerBranch) {
    // Reduced rather than refused, so the pass still reads something, but never
    // silently: a reduction the operator cannot see is indistinguishable from the
    // starvation it replaced. Counts only - no branch names, no paths.
    console.warn(
      "[foundation:pass:budget]",
      JSON.stringify({
        event: "content_reads_reduced",
        branchesRead: selected.length,
        requestedPerBranch,
        grantedPerBranch: perBranchContentReads,
        fundedPool: pool,
        requestsUsed: budget.requests,
      }),
    );
  }

  for (const branch of selected) {
    const reader = await openCurrentStatePassWithBudget(
      {
        ...options,
        ref: branch.name,
        knownCommitSha: branch.sha,
        contentEvidence,
        maxContentReads: perBranchContentReads,
      },
      budget,
    );
    branches.push({
      name: branch.name,
      sha: branch.sha,
      isDefault: branch.name === options.defaultBranch,
      reader,
    });
    for (const cause of reader.inconclusiveCauses) {
      causes.push({ code: cause.code, detail: `${branch.name}: ${cause.detail}` });
    }
    logBranchShortfall(branch.name, reader);
  }

  logPassBudget({
    branchesListed: listing.branches.length,
    branchesRead: selected.length,
    perBranchContentReads,
    pool,
    contentReadsUsed: branches.reduce((total, b) => total + b.reader.contentReadsUsed, 0),
    requestsUsed: budget.requests,
    exhausted: budget.exhausted,
    branchesSkipped: skipped.length,
    listingComplete: listing.complete,
  });

  return new RepositoryStateReader({
    branches,
    defaultBranch: options.defaultBranch,
    listing,
    causes,
    coverageCauses,
    branchesSkipped: skipped,
    budget,
  });
}

/**
 * Say *which* branch could not be fully read, and why, at the moment it happens.
 *
 * The causes were already being recorded on the reader; what was missing was the
 * operator-facing line. A pass that runs out of budget reports the same
 * `insufficient` as a repository that is genuinely too large, a truncated tree, or
 * a rate limit - four very different problems with four different fixes, and
 * until now nothing on the server said which one had happened.
 *
 * `budget_exhausted` and `rate_limited` are the two that were invisible: both are
 * properties of the *moment* rather than of the branch, so they were never going
 * to show up as a repository fact, and both are exactly the ones an operator can
 * act on by raising a ceiling.
 *
 * The branch name is here, and only here. The routine per-run summary lines keep
 * branch names out because they are project structure and the aggregator is
 * world-readable; a diagnostic that cannot name the branch it is complaining
 * about is not actionable, so this one line earns it. No rule text, no file
 * paths, no content, per the privacy contract in lib/analytics/events.ts.
 */
function logBranchShortfall(branch: string, reader: CurrentStateReader): void {
  const causes = reader.inconclusiveCauses;
  if (causes.length === 0) return;
  console.warn(
    "[foundation:pass:branch]",
    JSON.stringify({
      event: "branch_inconclusive",
      branch,
      reasons: [...new Set(causes.map((cause) => cause.code))],
      contentReadsUsed: reader.contentReadsUsed,
      contentReadsRequested: reader.contentEvidenceStats.reads,
    }),
  );
}

/**
 * One line per repository pass: what it was allowed to spend against what it did.
 *
 * This is the line that makes the budget arithmetic checkable after the fact. A
 * capture that reported `insufficient` used to leave no trace of whether it had
 * run out of money or simply found nothing to decide, and "we spent exactly what
 * we budgeted" is the difference between a repository problem and a ceiling
 * problem. Counts only.
 */
function logPassBudget(input: {
  branchesListed: number;
  branchesRead: number;
  perBranchContentReads: number;
  pool: number;
  contentReadsUsed: number;
  requestsUsed: number;
  exhausted: boolean;
  branchesSkipped: number;
  listingComplete: boolean;
}): void {
  const line = {
    event: "pass_budget",
    ...input,
    // Unspent capacity, not refusals.
    //
    // This was `pool - contentReadsUsed`, which is backwards: it counted allowance
    // the pass simply did not need as allowance it was denied. Most rules never
    // spend their whole share, so a healthy pass reported a large positive number
    // and warned - while `branchesSkipped`, the count of branches that actually got
    // nothing, sat at zero on the same line. The line contradicted itself on every
    // normal capture, and the figure that would have identified the RC-2 starvation
    // was the one field nobody could trust.
    //
    // What was denied is reported per branch by `logBranchShortfall`, where a branch
    // that wanted reads and could not pay for them says so directly. Here the honest
    // figure is what is left over, and a warning means the pool was actually
    // exhausted or a branch was skipped.
    contentBudgetRemaining: Math.max(0, input.pool - input.contentReadsUsed),
  };
  if (input.exhausted || input.branchesSkipped > 0) {
    console.warn("[foundation:pass:budget]", JSON.stringify(line));
    return;
  }
  console.info("[foundation:pass:budget]", JSON.stringify(line));
}

/**
 * The default branch first, then the rest as GitHub listed them.
 *
 * Deterministic, and the ordering is a safety property rather than a preference:
 * when the per-pass branch cap binds, the branches that go unread are the
 * alphabetically later ones, so the default branch is read under every budget
 * that can read anything at all. The previous behaviour could not say that - a
 * cap on a single branch did not exist, because only one branch was ever read.
 */
function orderBranches(
  branches: Array<{ name: string; sha: string }>,
  defaultBranch: string,
): Array<{ name: string; sha: string }> {
  const isDefault = (branch: { name: string }) => branch.name === defaultBranch;
  return [...branches].sort((a, b) => {
    if (isDefault(a) && !isDefault(b)) return -1;
    if (!isDefault(a) && isDefault(b)) return 1;
    return 0;
  });
}
