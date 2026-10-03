/**
 * The ceilings on Foundation's repository reads.
 *
 * `lib/engine/foundation-budget.ts` holds the arithmetic every repository pass
 * spends its GitHub allowance from. Three properties matter and none is obvious
 * from the code alone:
 *
 * 1. a pass is sized from **the work it actually does**, not from the rule count
 *    alone, because sizing it too small starves a pass that is reading real branch
 *    states - and an exhausted budget reads as "we could not tell", which is safe
 *    but turns a resolvable cycle into `cannot_decide`;
 * 2. the shared pass is sized for **two halves**, so it is cheaper than two
 *    separate passes and dearer than one. A budget that did not say which of those
 *    it was would be unable to answer whether sharing was worth it;
 * 3. the budget funds **the reads its readers are allowed to make**. This is the
 *    property that was broken, and it is the reason for (1) and (2) being stated
 *    as they are: a pass funded for 20 content reads whose readers were each
 *    entitled to 4 across 12 branches could ask for 48, and every branch past the
 *    fifth returned `request_budget_exhausted` and recorded its rules as
 *    undecided. That is a claim about the repository which is entirely a claim
 *    about Veben's arithmetic, and it is now a claim the arithmetic can support.
 *
 * The budget exposes `exhausted` and `charge()` rather than its ceiling, so these
 * tests assert the observable behaviour - how many requests a pass may pay before
 * it stops - which is the number that actually bounds a capture.
 */

import { describe, expect, it } from "vitest";
import {
  BUDGET_SAFETY_MARGIN,
  MAX_PASS_CONTENT_READS,
  openRepositoryBudget,
  openRepositoryContentReadPool,
  passContentReadAllowance,
  repositoryPassRequestBudget,
  sharedPassContentReadPool,
  sharedRepositoryPassBudget,
} from "@/lib/engine/foundation-budget";
import { MAX_BRANCH_PAGES, MAX_CONTENT_BYTES } from "@/lib/connectors/github/current-state";
import {
  MAX_BRANCH_STATES,
  MAX_PER_BRANCH_CONTENT_READS,
  PER_BRANCH_CONTENT_READS,
} from "@/lib/engine/foundation-branches";
import { DEFAULT_MAX_CONTENT_READS } from "@/lib/engine/foundation-current-state";

/** How many requests a budget pays out before `exhausted`. */
function capacity(budget: { charge: () => void; exhausted: boolean }): number {
  let spent = 0;
  while (!budget.exhausted) {
    budget.charge();
    spent += 1;
    if (spent > 1_000) throw new Error("budget never exhausted");
  }
  return spent;
}

describe("a single repository pass is sized from the work it does", () => {
  it("covers a default branch, the branch listing, every branch state, content and a margin", () => {
    // The content term is `branch cap x per-branch share`, not `DEFAULT_MAX_CONTENT_READS`.
    // Those are equal at the default share by construction, which is why the old
    // formula looked right and why nothing tested the case where they diverge: the
    // 20 default reads were being spent by up to 12 readers allowed 4 each.
    const expected =
      1 +
      MAX_BRANCH_PAGES +
      MAX_BRANCH_STATES +
      MAX_BRANCH_STATES * PER_BRANCH_CONTENT_READS +
      BUDGET_SAFETY_MARGIN;

    expect(repositoryPassRequestBudget()).toBe(expected);
  });

  it("funds the readers' share of the whole branch cap, not one branch's worth", () => {
    // The regression this suite exists for. A pass must be able to pay every branch
    // its full share, because the readers divide the pool by the branch count they
    // actually found - and they are told the funded pool, so a shorter branch list
    // gets a bigger share rather than an unchanged per-branch one.
    expect(openRepositoryContentReadPool()).toBe(MAX_BRANCH_STATES * PER_BRANCH_CONTENT_READS);
    expect(openRepositoryContentReadPool()).toBeGreaterThan(DEFAULT_MAX_CONTENT_READS);
  });

  it("scales the content term with the caller's per-branch share", () => {
    expect(openRepositoryContentReadPool({ perBranchContentReads: 8 })).toBe(MAX_BRANCH_STATES * 8);
    expect(openRepositoryContentReadPool({ perBranchContentReads: 1 })).toBe(MAX_BRANCH_STATES);
  });

  it("treats a negative or absent share as the default rather than as no content", () => {
    // A caller asking for nothing gets the default share, because a pass that
    // cannot read content is a pass that cannot decide anything and would report
    // `insufficient` for every rule. The floor is 1: every branch must be able to
    // read at least its own first candidate.
    expect(openRepositoryContentReadPool({ perBranchContentReads: 0 })).toBe(
      openRepositoryContentReadPool(),
    );
    expect(openRepositoryContentReadPool({ perBranchContentReads: -3 })).toBe(
      openRepositoryContentReadPool(),
    );
    expect(PER_BRANCH_CONTENT_READS).toBeGreaterThanOrEqual(1);
  });

  it("caps an unbounded share at a ceiling rather than trusting it", () => {
    // `maxContentReads` is a caller-supplied cap. Without a ceiling, one large
    // value multiplies out to a budget large enough that the pass would read
    // without limit, which is the opposite of what a budget is for. The cap is
    // asserted to bind before it binds silently.
    expect(passContentReadAllowance({ branchCount: MAX_BRANCH_STATES, perBranch: 1_000 })).toBe(
      MAX_PASS_CONTENT_READS,
    );
    expect(MAX_PASS_CONTENT_READS).toBeLessThanOrEqual(MAX_BRANCH_STATES * MAX_PER_BRANCH_CONTENT_READS);
  });

  it("adds one request per unit of extra work on top", () => {
    // From a floor of one, because a pass always spends at least one request beyond
    // its repository cost - the comparison it cannot avoid making.
    const base = capacity(openRepositoryBudget({ perBranchContentReads: 1, perRule: 1 }));

    expect(capacity(openRepositoryBudget({ perBranchContentReads: 1, perRule: 10 }))).toBe(base + 9);
  });

  it("grows with the content share, so a caller that reads more is funded more", () => {
    // The arithmetic that connects a reader's allowance to the ceiling above it.
    const base = capacity(openRepositoryBudget({ perBranchContentReads: PER_BRANCH_CONTENT_READS, perRule: 1 }));
    const richer = capacity(openRepositoryBudget({ perBranchContentReads: PER_BRANCH_CONTENT_READS + 2, perRule: 1 }));

    expect(richer - base).toBe(MAX_BRANCH_STATES * 2);
  });

  it("never hands out a budget of zero for zero work", () => {
    // A pass with nothing to compare still resolves a default branch and lists
    // branches, so the floor is the repository cost, not zero.
    expect(capacity(openRepositoryBudget({ perBranchContentReads: 0, perRule: 0 }))).toBeGreaterThan(1);
  });
});

describe("the shared pass is sized for two halves", () => {
  it("funds every branch a full share of the doubled pool, and no more", () => {
    // Both halves read the same branches, so the content term is the per-branch
    // share doubled once - not doubled *after* being clamped to a single pass's
    // default. The old budget funded 40 while its readers could ask for 96, which is
    // the arithmetic this file's first describe block used to bless.
    const expected =
      1 +
      MAX_BRANCH_PAGES +
      MAX_BRANCH_STATES +
      MAX_PASS_CONTENT_READS +
      2 +
      BUDGET_SAFETY_MARGIN;

    // One rule, so the per-rule terms are the minimum of two.
    expect(capacity(sharedRepositoryPassBudget(1))).toBe(expected);
    expect(sharedPassContentReadPool()).toBe(MAX_PASS_CONTENT_READS);
  });

  it("funds the whole doubled share, not the single-pass default doubled", () => {
    expect(sharedPassContentReadPool()).toBeGreaterThan(DEFAULT_MAX_CONTENT_READS * 2);
  });

  it("grows with the rule count, which bounds both halves' per-unit work", () => {
    // The partial unique index allows one open violation per rule, so open
    // violations eligible for resolution cannot exceed the active rule count. Both
    // halves' per-unit terms are therefore bounded by the same fact, and one query
    // sizes the whole capture.
    expect(capacity(sharedRepositoryPassBudget(20))).toBe(
      capacity(sharedRepositoryPassBudget(1)) + 19 * 2,
    );
  });

  it("costs less than two separate passes and more than one", () => {
    const one = capacity(sharedRepositoryPassBudget(5));
    const onePass = () =>
      capacity(openRepositoryBudget({ perBranchContentReads: MAX_PER_BRANCH_CONTENT_READS, perRule: 5 }));
    const separate = onePass() * 2;

    // The saving is the second default-branch resolve and the second listing. The
    // cost is that the shared budget has to cover two halves' worth of work rather
    // than each half covering its own - which is the trade, stated as a number.
    expect(one).toBeLessThan(separate);
    expect(one).toBeGreaterThan(onePass());
  });

  it("treats a zero rule count as one, so the shared pass is never degenerate", () => {
    expect(capacity(sharedRepositoryPassBudget(0))).toBe(capacity(sharedRepositoryPassBudget(1)));
  });

  it("still stops, and stopping is an unknown rather than a clean answer", () => {
    const budget = sharedRepositoryPassBudget(1);
    const total = capacity(budget);

    expect(budget.exhausted).toBe(true);
    // Bounded is the point: a repository with many branches and many candidate files
    // must run out rather than spend without limit.
    expect(total).toBeLessThanOrEqual(MAX_PASS_CONTENT_READS + MAX_BRANCH_STATES + 32);
  });

  it("leaves content bytes per read untouched", () => {
    // Content size is a per-read limit, not a request count, so it is not part of a
    // request budget at all. Asserted because "bound the reads" and "bound the size"
    // are different controls and only one of them lives here.
    expect(MAX_CONTENT_BYTES).toBe(256 * 1024);
  });
});

describe("the funded pool divides into a per-branch share", () => {
  it("gives every branch an equal share and spends the pool exactly once", () => {
    // The property the whole change exists to establish: no branch can be refused
    // for want of reads while the pool still has reads left.
    const pool = sharedPassContentReadPool();
    const branches = MAX_BRANCH_STATES;
    const share = Math.floor(pool / branches);

    expect(share).toBe(MAX_PER_BRANCH_CONTENT_READS);
    expect(share * branches).toBe(pool);
  });

  it("over-funds a short branch list rather than under-funding a long one", () => {
    // A repository with four branches and the shared pool gives each one more than
    // the default share. The budget was sized for the cap, and an unspent allowance
    // is not a defect - a refused branch is.
    const pool = sharedPassContentReadPool();

    expect(Math.floor(pool / 4)).toBeGreaterThan(MAX_PER_BRANCH_CONTENT_READS);
    expect(Math.floor(pool / MAX_BRANCH_STATES)).toBeGreaterThanOrEqual(1);
  });
});