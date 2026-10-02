import { GitHubRequestBudget } from "@/lib/connectors/github/rate-limit";
import { MAX_BRANCH_PAGES } from "@/lib/connectors/github/current-state";
import { DEFAULT_MAX_CONTENT_READS } from "./foundation-current-state";
import { MAX_BRANCH_STATES } from "./foundation-branches";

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
 * Requests a repository-wide pass may spend, excluding per-rule comparisons.
 *
 * `contentReads` is the caller's own content-read allowance when it has one: a
 * caller that knows its budget should not have it silently divided by a branch
 * count it cannot see.
 */
export function repositoryPassRequestBudget(contentReads?: number): number {
  const contentAllowance = contentReads ?? DEFAULT_MAX_CONTENT_READS;
  return 1 + MAX_BRANCH_PAGES + MAX_BRANCH_STATES + contentAllowance + BUDGET_SAFETY_MARGIN;
}

/**
 * A budget for a repository-wide pass, plus one request per unit of extra work.
 *
 * `perRule` is the number of ancestry comparisons (resolution) or rules
 * (detection) that each get one request beyond the shared repository cost.
 */
export function openRepositoryBudget(
  options: { contentReads?: number; perRule?: number } = {},
): GitHubRequestBudget {
  const perRule = Math.max(options.perRule ?? 0, 1);
  return new GitHubRequestBudget({
    maxRequests: repositoryPassRequestBudget(options.contentReads) + perRule,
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
 */
export function sharedRepositoryPassBudget(perRule: number): GitHubRequestBudget {
  const rules = Math.max(perRule, 1);
  return new GitHubRequestBudget({
    maxRequests:
      1 +
      MAX_BRANCH_PAGES +
      MAX_BRANCH_STATES +
      DEFAULT_MAX_CONTENT_READS * 2 +
      rules * 2 +
      BUDGET_SAFETY_MARGIN,
  });
}