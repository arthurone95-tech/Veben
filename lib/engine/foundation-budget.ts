import { GitHubRequestBudget } from "@/lib/connectors/github/rate-limit";
import { MAX_BRANCH_PAGES } from "@/lib/connectors/github/current-state";
import {
  branchContentReadPool,
  MAX_BRANCH_STATES,
  MAX_PER_BRANCH_CONTENT_READS,
  PER_BRANCH_CONTENT_READS,
} from "./foundation-branches";

/**
 * How a repository-wide GitHub pass is budgeted.
 *
 * Foundation reads the repository once per capture: one pass, opened by the scan
 * and shared by the detection half and the resolution half (§5.2.2 of docs/20).
 * A caller that opens a pass of its own - resolution run on its own, a detection
 * pass invoked directly - still derives it here rather than re-deriving it.
 *
 * ## The formula
 *
 * A repository-wide pass spends requests in four places:
 *
 * 1. one request to resolve the repository's default branch,
 * 2. the branch listing, up to its own page cap,
 * 3. one tree read per branch state that is read, and
 * 4. the bounded content reads.
 *
 * Any caller that also needs one comparison per rule adds that on top, because
 * the number of rules is a fact about the caller's work and not about the shape
 * of the repository.
 *
 * ## Why it is derived rather than fixed
 *
 * Sizing this from the open-rule count alone was enough when a pass read exactly
 * one branch: the reader's own allowance was paid out of the headroom the small
 * formula left over. Repository-wide evaluation reads a listing and a tree per
 * branch, so the same formula ran the pass out of budget before it had read the
 * first candidate file, and a secret that was present came back `inconclusive`
 * rather than `violated`. An exhausted budget that reads as "we could not tell"
 * is correct, but self-inflicted exhaustion is a defect, so the allowance is
 * derived from the work the pass actually does.
 *
 * ## The ceiling
 *
 * This is still a hard stop, and it still resolves to `inconclusive` rather than
 * to a clean verdict. A repository with many branches, many candidate files, or
 * many rules reports an unknown; it does not report compliance.
 */

/** Requests set aside beyond the derived work, for the small reads that vary. */
export const BUDGET_SAFETY_MARGIN = 2;

/**
 * The most content reads one capture may spend on GitHub file contents.
 *
 * The safe API ceiling this product works under. With `MAX_BRANCH_STATES` at 12
 * and `MAX_PER_BRANCH_CONTENT_READS` at 8, the derived pool is exactly this
 * number, so today the ceiling and the derivation agree and the ceiling is
 * load-bearing only as a statement of intent.
 *
 * That is the point of it. The two terms it bounds were previously derived from
 * `DEFAULT_MAX_CONTENT_READS` while the readers were derived from a *different*
 * number, so raising either one - more branches, or a larger share for the two
 * halves - multiplied a capture's GitHub spend with nothing to stop it. This is
 * the single number that says no, and it is checked against the derivation rather
 * than trusted alongside it.
 *
 * Chosen to stay a small fraction of the authenticated hourly allowance, so a
 * capture cannot spend a project's whole daily budget on one scan.
 */
export const MAX_PASS_CONTENT_READS = 96;

/**
 * The content-read term of a repository-wide pass, derived from the branches.
 *
 * This is the single place the pass-wide content allowance is computed, and the
 * reason `MAX_PASS_CONTENT_READS` is applied here rather than at each call site:
 * a budget that funds one number while its readers spend another is how the pass
 * ended up able to spend 96 requests against a funded 40 (docs/14 entry 102).
 *
 * `perBranch` is what each branch reader will be allowed; the pool is that times
 * the branch count, which is the most the readers can spend in aggregate. The
 * pass divides the pool back out per branch (`contentReadsPerBranch`), so
 * funded >= spendable holds by construction rather than by coincidence.
 *
 * ## Why the defaults differ between the two passes
 *
 * `perBranch` defaults to `PER_BRANCH_CONTENT_READS` (a single-half pass's share),
 * which is what a standalone pass's readers actually take. The shared pass asks
 * for `MAX_PER_BRANCH_CONTENT_READS` explicitly, because both halves read the
 * same branches and each is entitled to its own share.
 *
 * Defaulting both to the larger number would have papered over the defect rather
 * than fixed it: a standalone pass would have been funded 96 while its readers
 * spent 48, which never starves but is no longer a budget "sized from the work it
 * actually does", and it would hide the next arithmetic error in exactly the same
 * way this one was hidden.
 *
 * A non-positive or non-finite `perBranch` falls back to the default rather than
 * to zero. A pass funded for no content reads cannot decide a single
 * content-backed rule, so every one of them returns `insufficient` - the pass
 * would manufacture the very unknown it is meant to avoid, and it would do so
 * silently, because an exhausted budget and a zero-content budget look identical
 * from the outside. A caller that genuinely wants no content reads should not
 * open a repository pass at all.
 */
export function passContentReadAllowance(options: {
  /** How many branch states the pass may read. Defaults to the per-pass cap. */
  branchCount?: number;
  /** Content reads per branch. Defaults to a single-half pass's share. */
  perBranch?: number;
} = {}): number {
  const branchCount = Number.isFinite(options.branchCount)
    ? Math.max(options.branchCount ?? MAX_BRANCH_STATES, 0)
    : MAX_BRANCH_STATES;
  const perBranch =
    Number.isFinite(options.perBranch) && (options.perBranch ?? 0) > 0
      ? (options.perBranch as number)
      : PER_BRANCH_CONTENT_READS;
  return Math.min(
    branchContentReadPool(branchCount, perBranch),
    MAX_PASS_CONTENT_READS,
  );
}

/** The fixed, branch-independent cost of opening and describing a repository. */
export function repositoryFixedRequestCost(): number {
  // One default-branch resolve, the branch listing up to its page cap, and one
  // tree read per branch state that is read.
  return 1 + MAX_BRANCH_PAGES + MAX_BRANCH_STATES;
}

/**
 * Requests a repository-wide pass may spend, excluding per-rule comparisons.
 *
 * `perBranchContentReads` is the *per-branch* allowance, because that is what the
 * pass's readers actually take. It is multiplied by the branch count here rather
 * than being used as a pass-wide figure, which is the correction: the old
 * signature took a pass-wide number and handed it straight to a budget whose
 * readers were dividing a different pass-wide number among themselves.
 */
export function repositoryPassRequestBudget(perBranchContentReads?: number): number {
  const branches = MAX_BRANCH_STATES;
  return (
    repositoryFixedRequestCost() +
    passContentReadAllowance({ branchCount: branches, perBranch: perBranchContentReads }) +
    BUDGET_SAFETY_MARGIN
  );
}

/**
 * A budget for a repository-wide pass, plus one request per unit of extra work.
 *
 * `perRule` is the number of ancestry comparisons (resolution) or rules
 * (detection) that each get one request beyond the shared repository cost.
 *
 * `perBranchContentReads` is per branch, matching what the readers take; see
 * `repositoryPassRequestBudget`. It was called `contentReads` and read as a
 * pass-wide figure, which is the ambiguity this module now refuses to carry.
 */
export function openRepositoryBudget(
  options: { perBranchContentReads?: number; perRule?: number } = {},
): GitHubRequestBudget {
  const perRule = Math.max(options.perRule ?? 0, 1);
  return new GitHubRequestBudget({
    maxRequests: repositoryPassRequestBudget(options.perBranchContentReads) + perRule,
  });
}

/**
 * The content-read term the caller must publish to the pass it opens with this
 * budget, so the readers divide the funded pool rather than assuming one.
 *
 * Exported as a pair with `openRepositoryBudget` because the two must travel
 * together: a budget that funds a pool the pass does not know about is the
 * mismatch this whole module exists to remove.
 */
export function openRepositoryContentReadPool(
  options: { perBranchContentReads?: number } = {},
): number {
  return passContentReadAllowance({
    branchCount: MAX_BRANCH_STATES,
    perBranch: options.perBranchContentReads,
  });
}

/**
 * One budget for the single pass that serves detection *and* resolution.
 *
 * ## What sharing saves and what it costs
 *
 * Sharing removes the second default-branch resolve and the second branch listing
 * - four requests of the 78 the two separate passes could spend between them.
 *
 * It does not remove the two halves' work. Both may read candidate file content on
 * the same branch, and resolution may compare ancestry once per open violation, so
 * the terms that scale with work are counted **twice**, not halved. The ceiling is
 * therefore lower than two independent passes and higher than one:
 * `78 + 2*rules` for separate passes against
 * `1 + pages + states + 2*content + 2*rules + margin` shared.
 *
 * `perRule` is the active rule count and bounds both per-unit terms from the same
 * fact: the partial unique index allows only one open violation per rule, so open
 * violations eligible for verification cannot exceed the rules that could produce
 * them. No second query for the open rows is needed to size this.
 *
 * ## Why the ceiling still resolves to unknown
 *
 * An exhausted shared budget is one honest failure for one capture rather than two
 * partial answers from two passes over a repository that may have changed between
 * them, and exhaustion downgrades to `insufficient`/`cannot_decide` in both halves.
 * Nothing about a hard stop was relaxed to make the sharing work.
 *
 * ## The content term is the branch allocation, not a constant
 *
 * This used to spend `DEFAULT_MAX_CONTENT_READS * 2` - 40 - on content while the
 * readers it was funding were each allowed 8 across 12 branches, so the pass could
 * reach 96. The last six branches read their listing, found their tree, and then
 * returned `budget_exhausted` on the first candidate file, which surfaced as
 * `insufficient` on rules that were in fact decidable. The content term is now
 * `branchContentReadPool(MAX_BRANCH_STATES, MAX_PER_BRANCH_CONTENT_READS)`,
 * capped by `MAX_PASS_CONTENT_READS`, and the pass divides it back out per branch.
 *
 * `perRule` remains, because it is a fact about the caller's work rather than
 * about the shape of the repository.
 */
export function sharedRepositoryPassBudget(perRule: number): GitHubRequestBudget {
  const rules = Math.max(perRule, 1);
  return new GitHubRequestBudget({
    maxRequests:
      repositoryFixedRequestCost() +
      // Both halves read the same branches and each is entitled to its own share,
      // so the pool is `branches x MAX_PER_BRANCH_CONTENT_READS`. The doubled term
      // used to be `DEFAULT_MAX_CONTENT_READS * 2`, taken as a pass-wide figure,
      // which funded 40 against readers that could spend 96.
      passContentReadAllowance({
        branchCount: MAX_BRANCH_STATES,
        perBranch: MAX_PER_BRANCH_CONTENT_READS,
      }) +
      rules * 2 +
      BUDGET_SAFETY_MARGIN,
  });
}

/**
 * The content-read pool `sharedRepositoryPassBudget` funds.
 *
 * Published separately so `openSharedRepositoryPass` can hand the readers the same
 * number the budget was built from. Deriving it in two places would recreate the
 * mismatch, which is the defect; deriving it once and passing it is the fix.
 */
export function sharedPassContentReadPool(): number {
  return passContentReadAllowance({
    branchCount: MAX_BRANCH_STATES,
    perBranch: MAX_PER_BRANCH_CONTENT_READS,
  });
}