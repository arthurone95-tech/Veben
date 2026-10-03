import { resolveDefaultBranch } from "@/lib/connectors/github/current-state";
import {
  openRepositoryStatePass,
  SHARED_PASS_CONTENT_READS_PER_BRANCH,
  type RepositoryStateReader,
} from "./foundation-branches";
import { sharedPassContentReadPool, sharedRepositoryPassBudget } from "./foundation-budget";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";

/**
 * The one repository pass both halves of a capture read.
 *
 * ## Why this module exists
 *
 * Foundation has two halves that both need the repository: detection, which opens
 * violations, and resolution, which closes them. Run separately, each opened its
 * own pass, and they disagreed in a way neither could see - the first resolved the
 * default branch and listed the branches, then the second did it again, and a
 * branch created or deleted in between made the two halves describe repositories
 * that never coexisted. Both still reported success.
 *
 * So the pass is opened once, here, and handed to both. This module is the only
 * place that composes "resolve the default branch, then open the repository pass",
 * which keeps that knowledge out of the orchestrator and gives tests one seam
 * instead of two GitHub boundaries to stub.
 */
export interface SharedRepositoryPass {
  /** Both halves read this. Neither opens a pass of its own. */
  readonly reader: RepositoryStateReader;
  /** The branch the repository considers primary, resolved once for both halves. */
  readonly defaultBranch: string;
}

export interface SharedPassInput {
  accessToken: string;
  repo: { owner: string; repo: string };
  /** The project's active rule count, which sizes the per-unit budget terms. */
  ruleCount: number;
  /** Forwarded to the repository pass, for tests. */
  pass?: {
    maxContentReads?: number;
    maxBranches?: number;
    sleep?: () => Promise<void>;
    now?: () => number;
  };
}

/**
 * Open the single repository pass a capture's two halves share.
 *
 * Returns `null` only when the repository could not be established at all, which
 * today means GitHub would not name a default branch. That is deliberately not an
 * error: the caller falls back to its commit window, and resolution reports
 * `verify_failed`. Those are exactly the answers the two halves would have given
 * on their own, so sharing the pass changes the cost of a capture and not what a
 * capture can conclude.
 *
 * ## The allowances are sized for two halves, because there are two
 *
 * The budget covers both halves' requests, and the per-branch content allowance is
 * doubled. The doubling is not headroom for comfort: the content-read counter lives
 * on the branch reader and is shared across every rule evaluated against that
 * branch, so a single-half share lets detection spend all of it and leaves
 * resolution with nothing to decide with. That produces `cannot_decide` on a branch
 * that does hold a candidate file - safe, and quietly wrong about the project's
 * repairability.
 *
 * Doubled once, because there are two halves. Not per rule: the counter is already
 * shared across rules, so that would be unbounded work wearing a budget's name.
 *
 * ## The budget and the readers are told the same number
 *
 * `sharedPassContentReadPool` is the content term the budget was built from, and
 * it is handed to the pass rather than recomputed there. That is the whole fix for
 * the mismatch this module used to have: the budget funded 40 content reads while
 * the readers were each allowed 8 across up to 12 branches, so the pass could ask
 * for 96 and every branch after the fifth answered `budget_exhausted`. A pass that
 * knows what it was given cannot overspend it.
 */
export async function openSharedRepositoryPass(
  input: SharedPassInput,
): Promise<SharedRepositoryPass | null> {
  const budget = sharedRepositoryPassBudget(input.ruleCount);
  try {
    const defaultBranch = await resolveDefaultBranch(input.accessToken, input.repo, { budget });
    const perBranch = input.pass?.maxContentReads ?? SHARED_PASS_CONTENT_READS_PER_BRANCH;
    const reader = await openRepositoryStatePass(
      {
        accessToken: input.accessToken,
        repo: input.repo,
        defaultBranch,
        maxContentReads: perBranch,
        // The exact content term this budget was built from. Passing the caller's
        // own `maxContentReads` through unchanged is safe in both directions: a
        // smaller cap is honoured as-is by `contentReadsPerBranch`, and a larger
        // one is reduced to what the pool can carry rather than allowed to overrun
        // it. A pool larger than the readers will spend is not a defect - unused
        // budget costs nothing - so there is no reason to shrink it here.
        contentReadPool: sharedPassContentReadPool(),
        ...(input.pass?.maxBranches !== undefined ? { maxBranches: input.pass.maxBranches } : {}),
        ...(input.pass?.sleep ? { sleep: input.pass.sleep } : {}),
        ...(input.pass?.now ? { now: input.pass.now } : {}),
      },
      budget,
    );
    return { reader, defaultBranch };
  } catch (error) {
    // Contained here rather than thrown: the reader is documented not to throw for
    // an unknown repository state, so this is a default-branch resolution failure
    // or a defect, and either way the caller reports it through the halves that
    // need to. A scan that detected a breach must not be reported as failed because
    // the shared pass could not be opened.
    console.warn(
      "[foundation:pass]",
      safeFailureMessage(error, "the repository could not be read for this capture"),
    );
    return null;
  }
}