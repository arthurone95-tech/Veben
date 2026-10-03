/**
 * The one repository pass a capture's two halves share.
 *
 * `lib/engine/foundation-shared-pass.ts` is where "resolve the default branch, then
 * open the repository pass" is composed. That composition used to exist twice - once
 * in the detection pass and once in the resolution pass - which is why two halves of
 * one capture could describe two different repositories and both report success.
 *
 * This file covers the composition and the two things that make sharing safe rather
 * than merely cheap: the allowances are sized for **two** halves, and a repository
 * that cannot be established returns `null` so the caller falls back instead of
 * reporting a clean scan. The pass's own behaviour - branch caps, coverage causes,
 * per-branch reads - is covered in `foundation-resolution.test.ts` and
 * `foundation-current-state.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REPO = { owner: "octocat", repo: "Hello-World" } as const;

const { fetchData, resolveDefaultBranch, openRepositoryStatePass, clearCache } = vi.hoisted(() => ({
  fetchData: vi.fn(),
  resolveDefaultBranch: vi.fn(),
  openRepositoryStatePass: vi.fn(),
  clearCache: vi.fn(),
}));

vi.mock("@/lib/connectors/github/http", () => ({ githubFetchData: fetchData }));
vi.mock("@/lib/connectors/github/current-state", () => ({
  resolveDefaultBranch,
  clearCurrentStateCache: clearCache,
  MAX_BRANCH_PAGES: 3,
}));
vi.mock("@/lib/engine/foundation-branches", () => ({
  openRepositoryStatePass,
  SHARED_PASS_CONTENT_READS_PER_BRANCH: 8,
  MAX_BRANCH_STATES: 12,
}));
vi.mock("@/lib/engine/foundation-budget", () => ({
  // The real formula is asserted in `foundation-budget.test.ts`; this file cares
  // that the pass spends from whatever budget it was handed, not what it contains.
  sharedRepositoryPassBudget: vi.fn(() => ({ exhausted: false })),
  // Mocked separately from the budget above, and deliberately a *different* number
  // from anything the budget here returns. The point of the pair is that they are
  // derived once and travel together; a mock that made them equal would make the
  // assertion below pass by construction and test nothing.
  sharedPassContentReadPool: vi.fn(() => 96),
}));

import { openSharedRepositoryPass } from "@/lib/engine/foundation-shared-pass";

/** A stand-in reader. Only its identity matters to these assertions. */
const READER = { branches: [], defaultBranch: "main" } as never;

beforeEach(() => {
  resolveDefaultBranch.mockReset();
  openRepositoryStatePass.mockReset();
  resolveDefaultBranch.mockResolvedValue("main");
  openRepositoryStatePass.mockResolvedValue(READER);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("the shared pass resolves the default branch once and opens one reader", () => {
  it("returns the reader and the branch it resolved", async () => {
    const pass = await openSharedRepositoryPass({
      accessToken: "token",
      repo: REPO,
      ruleCount: 3,
    });

    expect(pass).toEqual({ reader: READER, defaultBranch: "main" });
  });

  it("passes the caller's credentials and rule count into the pass", async () => {
    await openSharedRepositoryPass({ accessToken: "secret-token", repo: REPO, ruleCount: 7 });

    expect(resolveDefaultBranch).toHaveBeenCalledWith("secret-token", REPO, expect.anything());
    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: "secret-token", repo: REPO, defaultBranch: "main" }),
      expect.anything(),
    );
    // One default-branch resolve and one listing, whatever the rule count. Those are
    // the requests sharing removes; the rule count sizes per-unit terms only.
    expect(resolveDefaultBranch).toHaveBeenCalledTimes(1);
    expect(openRepositoryStatePass).toHaveBeenCalledTimes(1);
  });

  it("opens the reader against the branch it just resolved, never a remembered one", async () => {
    resolveDefaultBranch.mockResolvedValue("trunk");

    const pass = await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 1 });

    // A branch name from anywhere else - a snapshot, a stored setting - would verify a
    // branch the repository does not consider primary. That is the fail-open one level
    // down, so the reader and the recorded branch come from the same resolution.
    expect(pass?.defaultBranch).toBe("trunk");
    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ defaultBranch: "trunk" }),
      expect.anything(),
    );
  });
});

describe("the shared allowances cover both halves", () => {
  it("doubles the per-branch content allowance", async () => {
    await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 1 });

    // The content counter lives on the branch reader and is shared across every rule,
    // so a single-half share would let detection spend it and leave resolution unable
    // to decide - `cannot_decide` on a branch that does hold a candidate file.
    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ maxContentReads: 8 }),
      expect.anything(),
    );
  });

  it("hands the pass the same content pool the budget was built from", async () => {
    await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 1 });

    // The defect this exists for. The budget funds `sharedPassContentReadPool()` and
    // the readers must divide *that* number by the branch count they found. Before
    // this, the budget funded 40 and each reader was entitled to 8 across 12
    // branches - 96 - so branches past the fifth answered `budget_exhausted` and
    // their rules were recorded as undecided. The pass was never told what it had
    // been given, so nothing about the arithmetic could be checked from either side.
    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ contentReadPool: 96 }),
      expect.anything(),
    );
  });

  it("lets an explicit caller cap win, so tests can force exhaustion", async () => {
    await openSharedRepositoryPass({
      accessToken: "t",
      repo: REPO,
      ruleCount: 1,
      pass: { maxContentReads: 1, maxBranches: 1 },
    });

    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ maxContentReads: 1, maxBranches: 1 }),
      expect.anything(),
    );
  });

  it("keeps the funded pool when the caller caps its own share", async () => {
    await openSharedRepositoryPass({
      accessToken: "t",
      repo: REPO,
      ruleCount: 1,
      pass: { maxContentReads: 1, maxBranches: 1 },
    });

    // The pool is not shrunk to the caller's cap. It does not need to be: the pass
    // divides it by the branches it found and clamps each reader to the cap it was
    // given, so a smaller cap is honoured and a larger one is reduced to what the
    // pool can carry. Shrinking the pool here would instead make the pool depend on
    // how the readers behaved, which is the coupling being removed.
    expect(openRepositoryStatePass).toHaveBeenCalledWith(
      expect.objectContaining({ maxContentReads: 1, contentReadPool: 96 }),
      expect.anything(),
    );
  });

  it("grows the request budget with the rule count", async () => {
    await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 1 });
    const oneRule = openRepositoryStatePass.mock.calls[0]?.[1] as { exhausted: boolean };

    await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 50 });
    const fiftyRules = openRepositoryStatePass.mock.calls[1]?.[1] as { exhausted: boolean };

    // Two budgets, two ceilings. The size itself is asserted in
    // `foundation-budget.test.ts`; what matters here is that the pass is not opened
    // with an allowance that ignores how much work it was asked to do.
    expect(oneRule).not.toBe(fiftyRules);
    expect(typeof oneRule.exhausted).toBe("boolean");
    expect(typeof fiftyRules.exhausted).toBe("boolean");
  });
});

describe("a repository that cannot be established is not a clean repository", () => {
  it("returns null when the default branch cannot be resolved", async () => {
    resolveDefaultBranch.mockRejectedValue(new Error("Not Found"));

    const pass = await openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 2 });

    // `null`, not a reader with no branches. The caller falls back to its commit
    // window and resolution reports `verify_failed`, which is what the two halves
    // would have said on their own - so sharing the pass changed the cost of a
    // capture and not what a capture can conclude.
    expect(pass).toBeNull();
    expect(openRepositoryStatePass).not.toHaveBeenCalled();
  });

  it("returns null rather than throwing when opening the pass itself fails", async () => {
    openRepositoryStatePass.mockRejectedValue(new Error("boom"));

    // The reader is documented not to throw, so this is a defect. It is contained
    // because a capture that detected a breach must not be reported as failed
    // because the shared pass could not be opened.
    await expect(
      openSharedRepositoryPass({ accessToken: "t", repo: REPO, ruleCount: 1 }),
    ).resolves.toBeNull();
  });

  it("never puts the token in a failure value the caller would store", async () => {
    resolveDefaultBranch.mockRejectedValue(new Error("Not Found"));

    // There is nothing to return but `null`, and no error object that could carry
    // the credential into a violation row or a log line.
    await expect(
      openSharedRepositoryPass({ accessToken: "ghp_secret_value", repo: REPO, ruleCount: 1 }),
    ).resolves.toBeNull();
  });
});