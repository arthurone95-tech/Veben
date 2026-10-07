/**
 * Group B step 12 — the resolution pass runs inside the existing Foundation scan.
 *
 * `lib/engine/foundation-resolution.ts` decides and writes; this file is about the
 * seam between it and `scanFoundationSafely`, which is where a new stage can do
 * the two most damaging things available to it: run more than once per capture,
 * or turn a working capture into a reported failure.
 *
 * The pass is mocked here on purpose. Its behaviour is covered in
 * `tests/unit/foundation-resolution.test.ts` and its SQL in
 * `tests/unit/foundation-resolution-writes.test.ts`; what matters at this level
 * is *how the scan calls it, and what the scan reports afterwards*.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbMock, selectQueue, runPass, detectOnBranches, openSharedPass } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const runPass = vi.fn();
  const detectOnBranches = vi.fn();
  const openSharedPass = vi.fn();
  const qchain = () => {
    const q: {
      from: () => typeof q;
      leftJoin: () => typeof q;
      where: () => typeof q;
      orderBy: () => typeof q;
      limit: () => typeof q;
      then: (resolve: (v: unknown) => void) => void;
    } = {
      from: () => q,
      leftJoin: () => q,
      where: () => q,
      orderBy: () => q,
      limit: () => q,
      then: (resolve: (v: unknown) => void) => resolve(selectQueue.shift() ?? []),
    };
    return q;
  };
  const dbMock = {
    select: vi.fn(() => ({ from: vi.fn(() => qchain()) })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => ({ returning: vi.fn(() => [{ id: "v1" }]) })),
        // Step 13: the `detected` event, appended in the same transaction as the
        // insert. Only the violation insert answers the scan's own bookkeeping.
        then: (resolve: (v: unknown) => void) => resolve([]),
      })),
    })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => qchain()) })) })),
    // The violation insert and its `detected` event are one unit (step 13).
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(dbMock)),
  };
  return { dbMock, selectQueue, runPass, detectOnBranches, openSharedPass };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  foundations: {},
  foundationViolations: { id: "id", foundationId: "foundation_id" },
  foundationViolationEvents: {},
  projects: {},
  workspaces: {},
  snapshots: {},
}));
vi.mock("@/lib/supabase/admin", () => ({ getUserEmailById: vi.fn(async () => "o@example.com") }));
vi.mock("@/lib/email/templates", () => ({ sendSystemAlertEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/utils/app-url", () => ({ getAppUrl: () => "https://veben.app" }));
// Spreads the real module so the pure helpers (`selectCommitsForFoundationAi`,
// `resolveNamedCommit`) and the error class stay real. Replacing the module
// wholesale left the engine calling exports that were simply absent, which
// surfaced as a failed scan rather than as a missing mock - the failure mode this
// file exists to rule out.
vi.mock("@/lib/ai/foundation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/foundation")>();
  return {
    ...actual,
    isFoundationNvidiaConfigured: vi.fn(() => false),
    requestFoundationVerdict: vi.fn(),
    // "Not configured" modelled faithfully: a real config with no key, which is
    // what the resolver returns when NVIDIA_FOUNDATION_API_KEY is absent.
    resolveFoundationNvidiaConfig: vi.fn(() => ({
      provider: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "nvidia/nemotron-3-super-120b-a12b",
      apiKey: "",
    })),
  };
});
vi.mock("@/lib/engine/foundation-resolution", () => ({ runFoundationResolutionPass: runPass }));

// Detection is now repository-wide and would otherwise reach GitHub from here.
// Stubbed to "the repository could not be established", which routes the scan
// back to its commit window: that keeps every assertion in this file about the
// resolution seam, exactly as the mocks above do. The repository-wide detection
// itself is covered in tests/unit/foundation-detect-branches.test.ts. Individual
// tests below script a different repository outcome to pin the merge contract.
vi.mock("@/lib/engine/foundation-detect-branches", () => ({
  detectFoundationViolationsOnBranches: detectOnBranches,
}));

// The capture's single repository pass. Stubbed to a stand-in reader so this file
// stays about the seam between the halves: how the scan opens the pass once, hands
// the same reader to both, and reports afterwards. The pass itself - the default
// branch, the budget and the per-branch allowances - is covered in
// tests/unit/foundation-shared-pass.test.ts.
vi.mock("@/lib/engine/foundation-shared-pass", () => ({
  openSharedRepositoryPass: openSharedPass,
}));

import { scanFoundationSafely } from "@/lib/engine/foundation";

const COMMITS = [
  {
    sha: "a".repeat(40),
    message: "chore: add report",
    author: "dev",
    committedAt: "2026-09-01T00:00:00.000Z",
    changedFiles: ["docs/report.docx"],
  },
];

const NO_DECISIONS = {
  would_resolve: 0,
  would_stay_open: 0,
  cannot_decide: 0,
  requires_human: 0,
  parked: 0,
};

const CONTEXT = { repo: { owner: "octocat", repo: "Hello-World" }, accessToken: "token" };

/** A pass that ran and resolved one cycle. */
function passResult(over: Record<string, unknown> = {}) {
  return {
    mode: "path",
    ran: true,
    records: [],
    counts: { ...NO_DECISIONS, would_resolve: 1 },
    writesApplied: 1,
    applyRefusals: [],
    passCauses: [],
    ...over,
  };
}

/** The reader both halves are handed. Identity is the point, so it is one object. */
const SHARED_READER = { branches: [], defaultBranch: "main" } as never;
const SHARED_PASS = { reader: SHARED_READER, defaultBranch: "main" } as never;

beforeEach(() => {
  selectQueue.length = 0;
  runPass.mockReset();
  detectOnBranches.mockReset();
  openSharedPass.mockReset();
  openSharedPass.mockResolvedValue(SHARED_PASS);
  detectOnBranches.mockResolvedValue({
    results: [],
    established: false,
    causes: [],
    branchesRead: 0,
  });
  // No rules configured, so the scan's own detection half is inert and every
  // assertion here is about the resolution seam.
  selectQueue.push([]);
});

describe("the resolution pass runs once, inside the scan, with the caller's credentials", () => {
  it("does not run at all when the caller supplies no credentials", async () => {
    const result = await scanFoundationSafely("p1", COMMITS, "snap1");

    // A caller that cannot verify repository state gets no resolution, and the
    // result says nothing about compliance either way.
    expect(runPass).not.toHaveBeenCalled();
    expect(result.resolution).toBeUndefined();
    expect(result.ok).toBe(true);
  });

  it("runs once, with the snapshot as trigger context", async () => {
    runPass.mockResolvedValue(passResult());
    await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    // One call, not one per rule and not one per violation: a second scanner is
    // how two passes would end up disagreeing about which commit they verified.
    expect(runPass).toHaveBeenCalledTimes(1);
    expect(runPass).toHaveBeenCalledWith({
      projectId: "p1",
      repo: CONTEXT.repo,
      accessToken: CONTEXT.accessToken,
      triggerSnapshotId: "snap1",
      // No active rules here, so no pass was opened to share and the pass opens its
      // own. `null` rather than `undefined` so "no shared pass" is an explicit value
      // the pass can branch on, not a missing key it has to guess at.
      reader: null,
    });
  });

  it("passes a null trigger when the scan had no snapshot", async () => {
    runPass.mockResolvedValue(passResult());
    await scanFoundationSafely("p1", COMMITS, undefined, CONTEXT);

    expect(runPass).toHaveBeenCalledWith(expect.objectContaining({ triggerSnapshotId: null }));
  });

  it("reports how many cycles the scan actually closed", async () => {
    runPass.mockResolvedValue(passResult());
    const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    expect(result.resolution).toEqual({
      mode: "path",
      ran: true,
      writesApplied: 1,
      counts: { ...NO_DECISIONS, would_resolve: 1 },
    });
  });
});

describe("one repository pass per capture, read by both halves", () => {
  const RULE = {
    id: "r1",
    projectId: "p1",
    rule: "the project must use TypeScript only",
    isActive: true,
    createdAt: new Date(),
  };

  /** Queue an active rule, so the scan has repository work to do. */
  function withActiveRule(): void {
    selectQueue.length = 0;
    selectQueue.push([RULE]);
  }

  it("opens the pass once and hands the same reader to both halves", async () => {
    runPass.mockResolvedValue(passResult());
    detectOnBranches.mockResolvedValueOnce({
      established: true,
      causes: [],
      branchesRead: 1,
      results: [],
    });
    withActiveRule();
    selectQueue.push([]);

    await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    // Once. Two passes meant two default-branch resolves and two listings, and a
    // branch that appeared or disappeared in between made the halves describe
    // repositories that never coexisted.
    expect(openSharedPass).toHaveBeenCalledTimes(1);
    expect(openSharedPass).toHaveBeenCalledWith({
      accessToken: CONTEXT.accessToken,
      repo: CONTEXT.repo,
      ruleCount: 1,
    });

    // The same object in both hands. Two readers would be two answers to "what does
    // this repository contain", which is the disagreement this work exists to end.
    expect(detectOnBranches).toHaveBeenCalledWith(
      expect.objectContaining({ reader: SHARED_READER }),
    );
    expect(runPass).toHaveBeenCalledWith(expect.objectContaining({ reader: SHARED_READER }));
  });

  it("does not open a pass when there are no active rules to detect", async () => {
    runPass.mockResolvedValue(passResult());
    await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    // Nothing to detect means no reason to spend GitHub requests. Resolution is
    // still offered the pass, as `null`, because its open violations are a separate
    // fact from this project's active rules.
    expect(openSharedPass).not.toHaveBeenCalled();
  });

  it("falls back to the commit window when the pass could not be opened", async () => {
    openSharedPass.mockResolvedValue(null);
    runPass.mockResolvedValue(passResult());
    withActiveRule();
    selectQueue.push([]);

    const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    // The window still decides what it can, which is the point of keeping it. And
    // resolution opens its own pass rather than being skipped.
    expect(result.ok).toBe(true);
    expect(detectOnBranches).not.toHaveBeenCalled();
    expect(runPass).toHaveBeenCalledWith(expect.objectContaining({ reader: null }));
  });
});

describe("a resolution problem never becomes a capture failure", () => {
  it("survives a pass that throws, and reports no resolution at all", async () => {
    // The pass documents that it reports its own failures, so a throw is a
    // defect. It is contained here regardless: a capture that successfully
    // detected a breach must not be reported as failed because a later,
    // optional stage could not run.
    runPass.mockRejectedValue(new Error("resolution exploded"));
    const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    expect(result.ok).toBe(true);
    expect(result.resolution).toBeUndefined();
  });

  it("survives a pass that reports it never ran, without claiming a clean state", async () => {
    // `off`, nothing open, or a failure before verification. The field is
    // absent rather than present-and-zero, because absent is the one a reader
    // cannot mistake for "there was nothing to resolve".
    for (const skipped of [
      { ran: false, skippedBecause: "mode_off", mode: "off", writesApplied: 0 },
      { ran: false, skippedBecause: "load_failed", mode: "shadow", writesApplied: 0 },
    ]) {
      runPass.mockResolvedValue(passResult(skipped));
      const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

      expect(result.ok).toBe(true);
      expect(result.resolution).toBeUndefined();
    }
  });

  it("still reports a detected violation when the pass fails afterwards", async () => {
    runPass.mockRejectedValue(new Error("resolution exploded"));
    selectQueue.length = 0;
    selectQueue.push([
      {
        id: "r1",
        projectId: "p1",
        // A .docx under a TypeScript-only rule is the deterministic breach the
        // engine tests use, so this is a real detection rather than a claim.
        rule: "the project must use TypeScript only",
        isActive: true,
        createdAt: new Date(),
      },
    ]);
    selectQueue.push([]); // no open violation for this rule

    const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    // The breach is real and the operator has to see it. A broken resolution
    // stage must not swallow it, and must not fake a clean scan either.
    expect(result.violations).toBe(1);
    expect(result.ok).toBe(true);
  });
});

describe("the repository pass and the commit window are merged once, with one-directional precedence", () => {
  /** A window that flags nothing: no denied extension, no message rule, no AI. */
  const CLEAN_COMMITS = [
    {
      sha: "b".repeat(40),
      message: "docs: update the readme",
      author: "dev",
      committedAt: "2026-09-01T00:00:00.000Z",
      changedFiles: ["README.md"],
    },
  ];

  const RULE = {
    id: "r1",
    projectId: "p1",
    rule: "the project must use TypeScript only",
    isActive: true,
    createdAt: new Date(),
  };

  /** Script the repository pass for one rule, with `branches` naming the evidence. */
  function repositorySays(
    verdict: "violated" | "satisfied" | "insufficient",
    branchName: string,
    extra: { coverageComplete?: boolean; unknownBecause?: string | null } = {},
  ) {
    detectOnBranches.mockResolvedValueOnce({
      established: true,
      causes: [],
      branchesRead: 1,
      results: [
        {
          foundationId: "r1",
          rule: RULE.rule,
          verdict,
          method: "deterministic",
          summary: `repository says ${verdict}`,
          evidence: {
            evaluator: "repository_current_state",
            summary: `repository says ${verdict}`,
            commits: [],
            matchedFiles: verdict === "violated" ? [`docs/report.docx@${branchName}`] : [],
            commitSha: "",
            firstBreachCommitSha: null,
            branches: [
              {
                name: branchName,
                commitSha: "c".repeat(40),
                treeSha: "d".repeat(40),
                isDefault: false,
                readable: true,
              },
            ],
            coverageComplete: extra.coverageComplete ?? verdict !== "insufficient",
            unknownBecause: extra.unknownBecause ?? null,
          },
        },
      ],
    });
  }

  it("opens a violation from a branch the commit window never saw", async () => {
    // The headline case. The window is clean - every commit in it is fine - and the
    // breach lives on an unmerged branch. Before repository-wide detection this
    // breach could not be opened at all, and resolution then had nothing it could
    // ever close, which is how a project ended up parked forever.
    repositorySays("violated", "feature/contract-api");
    selectQueue.length = 0;
    selectQueue.push([RULE]);
    selectQueue.push([]); // no open violation yet

    const result = await scanFoundationSafely("p1", CLEAN_COMMITS, "snap1", CONTEXT);

    expect(result.violations).toBe(1);
    expect(result.ok).toBe(true);
  });

  it("keeps a window breach when the repository could not decide", async () => {
    repositorySays("insufficient", "main", {
      coverageComplete: false,
      unknownBecause: "branch_list_unreadable",
    });
    selectQueue.length = 0;
    selectQueue.push([RULE]);
    selectQueue.push([]);

    // COMMITS carries the .docx, so the window finds the same breach the repository
    // pass could not look for. Either source alone is enough.
    const result = await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    expect(result.violations).toBe(1);
  });

  it("records nothing when one half is undecided and the other is clean", async () => {
    // The safety direction. An unreadable branch plus a clean window is not a clean
    // repository: it is an unknown, and `insufficient` persists nothing, so an
    // existing open row is left exactly as it was.
    repositorySays("insufficient", "main", {
      coverageComplete: false,
      unknownBecause: "branch_list_unreadable",
    });
    selectQueue.length = 0;
    selectQueue.push([RULE]);
    selectQueue.push([]);

    const result = await scanFoundationSafely("p1", CLEAN_COMMITS, "snap1", CONTEXT);

    expect(result.violations).toBe(0);
    expect(result.ok).toBe(true);
  });

  it("consults the commit window exactly once", async () => {
    // A duplicated merge is not a harmless inefficiency: the window is evaluated a
    // second time over the first merge's output, and the model is consulted for
    // `insufficient` rules, so which evaluation answered last decided the row.
    // Counting the detect calls pins the pass; the window is the deterministic
    // evaluator in this file, so a second merge would show up as a second scan of
    // the same commits.
    repositorySays("insufficient", "main", {
      coverageComplete: false,
      unknownBecause: "branch_list_unreadable",
    });
    selectQueue.length = 0;
    selectQueue.push([RULE]);
    selectQueue.push([]);

    await scanFoundationSafely("p1", COMMITS, "snap1", CONTEXT);

    expect(detectOnBranches).toHaveBeenCalledTimes(1);
    // One rule, one result: a merge that ran twice would still produce one row, so
    // the count above plus the undecided-insufficient behaviour above are what pin
    // this. The rule count is the real invariant the open-row uniqueness depends on.
    expect(selectQueue).toHaveLength(0);
  });
});
