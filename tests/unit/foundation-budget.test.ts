/**
 * The ceilings on Foundation's repository reads.
 *
 * `lib/engine/foundation-budget.ts` holds the arithmetic every repository pass
 * spends its GitHub allowance from. Two properties matter and neither is obvious
 * from the code alone:
 *
 * 1. a pass is sized from **the work it actually does**, not from the rule count
 *    alone, because sizing it too small starves a pass that is reading real branch
 *    states - and an exhausted budget reads as "we could not tell", which is safe
 *    but turns a resolvable cycle into `cannot_decide`;
 * 2. the shared pass is sized for **two halves**, so it is cheaper than two
 *    separate passes and dearer than one. A budget that did not say which of those
 *    it was would be unable to answer whether sharing was worth it.
 *
 * The budget exposes `exhausted` and `charge()` rather than its ceiling, so these
 * tests assert the observable behaviour - how many requests a pass may pay before
 * it stops - which is the number that actually bounds a capture.
 */

import { describe, expect, it } from "vitest";
import {
  BUDGET_SAFETY_MARGIN,
  openRepositoryBudget,
  repositoryPassRequestBudget,
  sharedRepositoryPassBudget,
} from "@/lib/engine/foundation-budget";
import { MAX_BRANCH_PAGES, MAX_CONTENT_BYTES } from "@/lib/connectors/github/current-state";
import { MAX_BRANCH_STATES } from "@/lib/engine/foundation-branches";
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
    const expected =
      1 + MAX_BRANCH_PAGES + MAX_BRANCH_STATES + DEFAULT_MAX_CONTENT_READS + BUDGET_SAFETY_MARGIN;

    expect(repositoryPassRequestBudget()).toBe(expected);
  });

  it("pays the caller's own content allowance rather than dividing it", () => {
    // A caller that knows its content budget must not have it silently divided by a
    // branch count it cannot see. That is what ran the pass dry before a candidate
    // file could be read.
    expect(repositoryPassRequestBudget(0)).toBe(1 + MAX_BRANCH_PAGES + MAX_BRANCH_STATES + BUDGET_SAFETY_MARGIN);
    expect(repositoryPassRequestBudget(5)).toBe(repositoryPassRequestBudget() - DEFAULT_MAX_CONTENT_READS + 5);
  });

  it("adds one request per unit of extra work on top", () => {
    // From a floor of one, because a pass always spends at least one request beyond
    // its repository cost - the comparison it cannot avoid making.
    const base = capacity(openRepositoryBudget({ contentReads: 1, perRule: 1 }));

    expect(capacity(openRepositoryBudget({ contentReads: 1, perRule: 10 }))).toBe(base + 9);
  });

  it("never hands out a budget of zero for zero work", () => {
    // A pass with nothing to compare still resolves a default branch and lists
    // branches, so the floor is the repository cost, not zero.
    expect(capacity(openRepositoryBudget({ contentReads: 0, perRule: 0 }))).toBeGreaterThan(1);
  });
});

describe("the shared pass is sized for two halves", () => {
  it("counts both halves' request-scaling terms", () => {
    const expected =
      1 +
      MAX_BRANCH_PAGES +
      MAX_BRANCH_STATES +
      DEFAULT_MAX_CONTENT_READS * 2 +
      2 +
      BUDGET_SAFETY_MARGIN;

    // One rule, so the per-rule terms are the minimum of two.
    expect(capacity(sharedRepositoryPassBudget(1))).toBe(expected);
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
    const separate = capacity(openRepositoryBudget({ contentReads: DEFAULT_MAX_CONTENT_READS, perRule: 5 })) * 2;

    // The saving is the second default-branch resolve and the second listing. The
    // cost is that the shared budget has to cover two halves' worth of work rather
    // than each half covering its own - which is the trade, stated as a number.
    expect(one).toBeLessThan(separate);
    expect(one).toBeGreaterThan(capacity(openRepositoryBudget({ contentReads: DEFAULT_MAX_CONTENT_READS, perRule: 5 })));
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
    expect(total).toBeLessThanOrEqual(MAX_BRANCH_STATES * 8 + DEFAULT_MAX_CONTENT_READS * 2 + 32);
  });

  it("leaves content bytes per read untouched", () => {
    // Content size is a per-read limit, not a request count, so it is not part of a
    // request budget at all. Asserted because "bound the reads" and "bound the size"
    // are different controls and only one of them lives here.
    expect(MAX_CONTENT_BYTES).toBe(256 * 1024);
  });
});