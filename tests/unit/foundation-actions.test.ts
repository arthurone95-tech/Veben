import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addFoundationRuleAction,
  deleteFoundationRuleAction,
  getFoundationClosedCyclesAction,
  getFoundationLifecycleAction,
  getFoundationRulesAction,
  getFoundationViolationsPageAction,
  runFoundationResolutionShadowAction,
  toggleFoundationRuleAction,
} from "@/lib/actions/foundation";

const {
  useQueue,
  whereArgs,
  dbMock,
  requireUserId,
  getProjectWithAccess,
  revalidatePath,
  runFoundationResolutionPass,
  decryptSecret,
} = vi.hoisted(() => {
  const useQueue: unknown[][] = [];
  /** Conditions passed to `.where()`, so a test can assert what a read filters on. */
  const whereArgs: unknown[] = [];
  const qchain = () => {
    type Chain = {
      from: () => Chain;
      leftJoin: () => Chain;
      where: (condition?: unknown) => Chain;
      orderBy: () => Chain;
      limit: () => Chain;
      then: (resolve: (v: unknown) => void) => void;
    };
    const q: Chain = {
      from: () => q,
      leftJoin: () => q,
      where: (condition?: unknown) => {
        whereArgs.push(condition);
        return q;
      },
      orderBy: () => q,
      limit: () => q,
      then: (resolve: (v: unknown) => void) => resolve(useQueue.shift() ?? []),
    };
    return q;
  };
  const thenable = () => ({
    limit: () => useQueue.shift() ?? [],
    then: (resolve: (v: unknown) => void) => resolve(useQueue.shift() ?? []),
  });
  const dbMock = {
    select: vi.fn((_topic?: unknown) => qchain()),
    insert: vi.fn((_topic?: unknown) => ({ values: vi.fn((_values?: unknown) => thenable()) })),
    update: vi.fn((_topic?: unknown) => ({
      set: vi.fn((_values?: unknown) => ({ where: vi.fn((_condition?: unknown) => thenable()) })),
    })),
    delete: vi.fn((_topic?: unknown) => ({ where: vi.fn((_condition?: unknown) => thenable()) })),
    // Step 13: rule deletion, human resolution, and the detection insert all put
    // their statements in one transaction, so a lifecycle event can never be
    // separated from the state change it announces.
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(dbMock)),
  };
  return {
    useQueue,
    whereArgs,
    dbMock,
    requireUserId: vi.fn((_userId?: unknown) => Promise.resolve("user1")),
    getProjectWithAccess: vi.fn(
      (_userId: string, _projectId: string): Promise<{ project: { id: string }; workspaceId: string } | null> =>
        Promise.resolve({ project: { id: "p1" }, workspaceId: "ws1" }),
    ),
    revalidatePath: vi.fn((_path: string) => undefined),
    // The pass itself is covered by tests/unit/foundation-resolution.test.ts.
    // Here it stands in for "verification ran and produced these decisions", so
    // the action is tested for what it adds: authorization, the honest state
    // machine, and the choice of ref.
    runFoundationResolutionPass: vi.fn(),
    decryptSecret: vi.fn((payload: string) => Promise.resolve(`token-for-${payload.length}`)),
  };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
// Column stubs: the actions only build Drizzle predicates from these, so plain
// strings are enough to assert the resulting shape without a database.
vi.mock("@/lib/db/schema", () => ({
  commits: { sha: "commits.sha", projectId: "commits.project_id", message: "commits.message" },
  foundations: {
    id: "foundations.id",
    projectId: "foundations.project_id",
    isActive: "foundations.is_active",
    createdAt: "foundations.created_at",
  },
  foundationViolations: {
    id: "foundation_violations.id",
    projectId: "foundation_violations.project_id",
    foundationId: "foundation_violations.foundation_id",
    status: "foundation_violations.status",
    verdict: "foundation_violations.verdict",
    method: "foundation_violations.method",
    summary: "foundation_violations.summary",
    matchedFiles: "foundation_violations.matched_files",
    evidence: "foundation_violations.evidence",
    commitSha: "foundation_violations.commit_sha",
    firstCommitSha: "foundation_violations.first_commit_sha",
    latestCommitSha: "foundation_violations.latest_commit_sha",
    detectedAt: "foundation_violations.detected_at",
    resolvedAt: "foundation_violations.resolved_at",
    resolvedBy: "foundation_violations.resolved_by",
    resolutionMethod: "foundation_violations.resolution_method",
    resolutionCommitSha: "foundation_violations.resolution_commit_sha",
    resolutionNote: "foundation_violations.resolution_note",
    resolutionEvidence: "foundation_violations.resolution_evidence",
    cycle: "foundation_violations.cycle",
    createdAt: "foundation_violations.created_at",
  },
  // Step 13 appends lifecycle events on rule deletion and on human resolution.
  // Step 14 reads them back for the cycle trail, so the mock is queryable now.
  foundationViolationEvents: {
    id: "foundation_violation_events.id",
    violationId: "foundation_violation_events.violation_id",
    projectId: "foundation_violation_events.project_id",
    cycle: "foundation_violation_events.cycle",
    event: "foundation_violation_events.event",
    method: "foundation_violation_events.method",
    note: "foundation_violation_events.note",
    commitSha: "foundation_violation_events.commit_sha",
    createdAt: "foundation_violation_events.created_at",
  },
  snapshots: { id: "snapshots.id", projectId: "snapshots.project_id", commitSha: "snapshots.commit_sha", capturedAt: "snapshots.captured_at" },
  projects: { id: "projects.id", workspaceId: "projects.workspace_id", repoUrl: "projects.repo_url" },
  connectorCredentials: {
    id: "connector_credentials.id",
    workspaceId: "connector_credentials.workspace_id",
    provider: "connector_credentials.provider",
    accessToken: "connector_credentials.access_token",
  },
}));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/connectors/credentials", () => ({ decryptSecret }));
// The mode parser stays real: the action's refusals are derived from it, and a
// test that mocked it would assert nothing about which values are honoured.
vi.mock("@/lib/engine/foundation-resolution", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/engine/foundation-resolution")>();
  return { ...actual, runFoundationResolutionPass };
});

const RULE = {
  id: "r1",
  projectId: "p1",
  rule: "never commit api keys",
  isActive: true,
  createdAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  useQueue.length = 0;
  whereArgs.length = 0;
});

describe("getFoundationRulesAction", () => {
  it("returns empty when the user has no access", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);
    expect(await getFoundationRulesAction("p1")).toEqual({ rules: [], openViolations: 0 });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("returns rules ordered by createdAt with the open violation count", async () => {
    useQueue.push([RULE]);
    useQueue.push([{ id: "v1" }, { id: "v2" }]);

    const result = await getFoundationRulesAction("p1");

    expect(result.openViolations).toBe(2);
    expect(result.rules).toEqual([
      { id: "r1", rule: "never commit api keys", isActive: true, createdAt: expect.any(String) },
    ]);
    expect(dbMock.select).toHaveBeenCalledTimes(2);
  });
});

describe("addFoundationRuleAction", () => {
  it("rejects a rule that is too short", async () => {
    const result = await addFoundationRuleAction("p1", "  x  ");
    expect(result).toEqual({ ok: false, code: "invalid", error: "Rule is too short." });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("trims and inserts an authorized rule, then revalidates", async () => {
    useQueue.push([]);
    const result = await addFoundationRuleAction("p1", "  never commit api keys  ");
    expect(result).toEqual({ ok: true });
    expect(dbMock.insert).toHaveBeenCalledTimes(1);
    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy).toHaveBeenCalled();
    expect(valuesSpy.mock.calls[0][0]).toEqual({ projectId: "p1", rule: "never commit api keys" });
    expect(revalidatePath).toHaveBeenCalled();
  });
});

describe("toggleFoundationRuleAction", () => {
  it("fails for a missing rule", async () => {
    useQueue.push([]);
    const result = await toggleFoundationRuleAction("nope", false);
    expect(result).toEqual({ ok: false, code: "not_found", error: "Rule not found." });
  });

  it("fails when the user cannot access the rule's project", async () => {
    useQueue.push([RULE]);
    getProjectWithAccess.mockResolvedValueOnce(null);
    const result = await toggleFoundationRuleAction("r1", false);
    expect(result).toEqual({ ok: false, code: "unauthorized", error: "Project not found." });
  });

  it("updates isActive for an accessible rule", async () => {
    useQueue.push([RULE]);
    useQueue.push([]);
    const result = await toggleFoundationRuleAction("r1", false);
    expect(result).toEqual({ ok: true });
    expect(dbMock.update.mock.calls[0][0]).toBeDefined();
    const setSpy = dbMock.update.mock.results[0].value.set;
    expect(setSpy.mock.calls[0][0]).toEqual({ isActive: false });
    expect(revalidatePath).toHaveBeenCalled();
  });
});

describe("deleteFoundationRuleAction", () => {
  it("supersedes open violations and detaches every row before deleting the rule", async () => {
    useQueue.push([RULE]);
    useQueue.push([
      { id: "v1", projectId: "p1", cycle: 2 },
    ]); // the rule's open rows, read for the superseded events
    useQueue.push([]); // supersede update
    useQueue.push([]); // per-row event insert
    useQueue.push([]); // remaining (satisfied) rows -> detached
    useQueue.push([]); // rule delete

    const result = await deleteFoundationRuleAction("r1");

    expect(result).toEqual({ ok: true });
    // Two updates, not one: only clearing the `open` rows left the satisfied
    // rows pointing at a rule that then failed to delete on the foreign key.
    expect(dbMock.update).toHaveBeenCalledTimes(2);
    expect(dbMock.delete).toHaveBeenCalledTimes(1);
    const openSet = dbMock.update.mock.results[0].value.set;
    const detachSet = dbMock.update.mock.results[1].value.set;
    expect(openSet.mock.calls[0][0]).toEqual({ status: "superseded", foundationId: null });
    expect(detachSet.mock.calls[0][0]).toEqual({ foundationId: null });
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("records a superseded event per open row, in the same transaction", async () => {
    useQueue.push([RULE]);
    useQueue.push([
      { id: "v1", projectId: "p1", cycle: 1 },
      { id: "v2", projectId: "p1", cycle: 2 },
    ]);
    useQueue.push([]); // supersede update
    useQueue.push([]); // event for v1
    useQueue.push([]); // event for v2
    useQueue.push([]); // detach
    useQueue.push([]); // rule delete

    await deleteFoundationRuleAction("r1");

    // One transaction for the whole sequence, so the rule cannot be deleted
    // while its breaches were left open and unattached.
    expect(dbMock.transaction).toHaveBeenCalledTimes(1);
    const values = dbMock.insert.mock.results.map((r) => r.value.values.mock.calls[0][0]);
    expect(values).toHaveLength(2);
    expect(values[0]).toEqual({
      violationId: "v1",
      projectId: "p1",
      cycle: 1,
      event: "superseded",
      commitSha: null,
      method: null,
      evidence: null,
      // The rule text is caller-supplied, so it stays out of the audit string.
      note: "The Foundation rule was deleted, so its open breach was superseded.",
    });
    expect(values[1]).toEqual(expect.objectContaining({ violationId: "v2", cycle: 2 }));
  });

  it("writes no event when the rule had no open breach", async () => {
    useQueue.push([RULE]);
    useQueue.push([]); // no open rows
    useQueue.push([]); // supersede update
    useQueue.push([]); // detach
    useQueue.push([]); // rule delete

    await deleteFoundationRuleAction("r1");

    // The supersede update still runs and matches nothing, which is harmless;
    // what must not happen is a `superseded` event for a row that was never
    // open, or one for a rule with no violations at all.
    expect(dbMock.insert).not.toHaveBeenCalled();
  });
});

/**
 * Step 11's review entry point.
 *
 * The action's job is not to decide anything - the pass does that - but to refuse
 * honestly. Every way it can fail to reach the repository has its own state, so
 * "I could not look" is never rendered as "nothing to resolve", which is the same
 * confusion that made the violations page report full compliance to a caller with
 * no access (docs/20 section 13, case 12).
 */
describe("runFoundationResolutionShadowAction", () => {
  const PROJECT = { workspaceId: "ws1", repoUrl: "https://github.com/octocat/Hello-World" };
  const SNAPSHOT = { id: "snap1", commitSha: "headsha1" };

  const passResult = (over: Record<string, unknown> = {}) => ({
    mode: "shadow",
    projectId: "p1",
    ref: "headsha1",
    ran: true,
    records: [],
    counts: {
      would_resolve: 0,
      would_stay_open: 0,
      cannot_decide: 0,
      requires_human: 0,
      parked: 0,
    },
    writesApplied: 0,
    passCauses: [],
    ...over,
  });

  const queue = (over: { project?: unknown; credential?: unknown; snapshot?: unknown } = {}) => {
    useQueue.push(over.project === undefined ? [PROJECT] : (over.project as unknown[]));
    useQueue.push(
      over.credential === undefined ? [{ accessToken: "encrypted" }] : (over.credential as unknown[]),
    );
    useQueue.push(over.snapshot === undefined ? [SNAPSHOT] : (over.snapshot as unknown[]));
  };

  beforeEach(() => {
    delete process.env.FOUNDATION_RESOLUTION_MODE;
    process.env.FOUNDATION_RESOLUTION_MODE = "shadow";
  });

  it("refuses a caller without project access and returns no decisions", async () => {
    // The workspace owner check inside getProjectWithAccess is what makes this
    // owner-only (D8). An unauthorized caller gets nothing that reads as a
    // compliant project.
    getProjectWithAccess.mockResolvedValueOnce(null);

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "unauthorized" });
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("reports the pass as disabled when it is not configured", async () => {
    delete process.env.FOUNDATION_RESOLUTION_MODE;

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "disabled" });
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("points an enforcement mode at capture instead of deciding anything", async () => {
    // Someone configuring `path` in order to review decisions must be told where
    // the work happens, rather than shown an empty decision list. This action
    // stays shadow-only by design: it has no credentials and cannot verify
    // repository state, so the write path belongs to the capture scan.
    process.env.FOUNDATION_RESOLUTION_MODE = "path";

    const result = await runFoundationResolutionShadowAction("p1");

    expect(result.state).toBe("disabled");
    if (result.state !== "disabled") throw new Error("expected disabled");
    expect(result.note).toMatch(/during capture/i);
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("reports a missing or unparseable repository separately", async () => {
    queue({ project: [{ workspaceId: "ws1", repoUrl: null }] });
    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "no_repo" });

    queue({ project: [{ workspaceId: "ws1", repoUrl: "https://gitlab.com/acme/app" }] });
    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "no_repo" });
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("reports an unconnected GitHub connector", async () => {
    queue({ credential: [] });

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "not_connected" });
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("reports an unreadable credential rather than a provider error", async () => {
    // The encryption key being absent is a configuration problem, not a GitHub
    // problem, and it must not be reported as one.
    queue();
    decryptSecret.mockRejectedValueOnce(new Error("CREDENTIALS_ENCRYPTION_KEY is not configured"));

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "no_key" });
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("reports an uncaptured project instead of inventing a ref", async () => {
    queue({ snapshot: [] });

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "unscanned" });
    expect(runFoundationResolutionPass).not.toHaveBeenCalled();
  });

  it("never hands the snapshot's commit to the pass as the state to verify", async () => {
    queue();
    runFoundationResolutionPass.mockResolvedValueOnce(passResult());

    await runFoundationResolutionShadowAction("p1");

    const input = runFoundationResolutionPass.mock.calls[0][0] as Record<string, unknown>;

    // The regression this pins: snapshots are also written from Vercel
    // production deployments, and a deployment can come from a branch the project
    // never tracked. The confirmed false clean verified the newest snapshot's
    // commit when that commit predated the commit that created the violation.
    // The snapshot is trigger context only.
    expect(input).not.toHaveProperty("ref");
    expect(Object.values(input)).not.toContain(SNAPSHOT.commitSha);
    expect(input).toMatchObject({
      triggerSnapshotId: "snap1",
      repo: { owner: "octocat", repo: "Hello-World" },
    });
  });

  it("has no reference to the snapshot commit in its source", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("lib/actions/foundation.ts", "utf8");

    // A runtime assertion is only as good as the next edit. The snapshot commit
    // must not reappear as a verification ref in the shadow action.
    //
    // Scoped to the shadow action's own body, not everything after it: the slice
    // used to run to end-of-file, so any later action in this module that mentions
    // a commit - such as the Foundation inspect read, which legitimately shows
    // which commit breached a rule - failed a guard about *verification*. The
    // guard's meaning is about resolving against a snapshot, so it has to end
    // where the shadow action ends.
    const start = source.indexOf("export async function runFoundationResolutionShadowAction");
    expect(start).toBeGreaterThan(-1);
    const rest = source.slice(start);
    const nextTopLevel = rest.slice(1).search(/\n(?:export (?:async )?function|export interface|export type|export const)/);
    const shadowAction = nextTopLevel === -1 ? rest : rest.slice(0, nextTopLevel + 1);
    expect(shadowAction).toContain("runFoundationResolutionShadowAction");
    expect(shadowAction).not.toContain("commitSha");
  });

  it("surfaces a pass that failed before deciding", async () => {
    queue();
    runFoundationResolutionPass.mockResolvedValueOnce(
      passResult({
        ran: false,
        skippedBecause: "verify_failed",
        error: { phase: "verify", message: "GitHub rate limit stopped the ref lookup." },
      }),
    );

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({
      state: "failed",
      message: "GitHub rate limit stopped the ref lookup.",
    });
  });

  it("distinguishes a pass with nothing to decide from a failure", async () => {
    queue();
    runFoundationResolutionPass.mockResolvedValueOnce(
      passResult({ skippedBecause: "no_open_violations" }),
    );

    expect(await runFoundationResolutionShadowAction("p1")).toEqual({ state: "no_open_violations" });
  });

  it("returns the decisions, and applies nothing while returning them", async () => {
    queue();
    const records = [
      {
        violationId: "v1",
        decision: "would_resolve" as const,
        reason: "No python files remain.",
      },
      {
        violationId: "v2",
        decision: "requires_human" as const,
        reason: "Needs a human decision with a reason.",
      },
    ];
    runFoundationResolutionPass.mockResolvedValueOnce(
      passResult({
        records,
        counts: {
          would_resolve: 1,
          would_stay_open: 0,
          cannot_decide: 0,
          requires_human: 1,
          parked: 0,
        },
      }),
    );

    const result = await runFoundationResolutionShadowAction("p1");

    expect(result).toEqual({
      state: "decided",
      mode: "shadow",
      records,
      counts: {
        would_resolve: 1,
        would_stay_open: 0,
        cannot_decide: 0,
        requires_human: 1,
        parked: 0,
      },
      writesApplied: 0,
    });
    // A shadow run changes nothing, so there is nothing to revalidate and no
    // reason to touch the violations or event tables.
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(dbMock.delete).not.toHaveBeenCalled();
  });
});

describe("getFoundationViolationsPageAction", () => {
  const violation = (over: Record<string, unknown> = {}) => ({
    id: "v1",
    rule: "never commit api keys",
    status: "open",
    cycle: 1,
    verdict: "violated",
    method: "deterministic",
    summary: "committed a credential",
    matchedFiles: ["config/secrets.ts"],
    evidence: null,
    commitSha: "abc1234",
    firstCommitSha: "abc1234",
    latestCommitSha: "abc1234",
    detectedAt: new Date("2026-09-20T10:00:00.000Z"),
    resolvedAt: null,
    resolvedBy: null,
    resolutionMethod: null,
    resolutionCommitSha: null,
    resolutionNote: null,
    resolutionEvidence: null,
    commitMessage: "Add config",
    createdAt: new Date("2026-09-20T10:00:00.000Z"),
    isActive: true,
    ...over,
  });

  it("reports no access instead of an empty, compliant-looking list", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);

    expect(await getFoundationViolationsPageAction("p1")).toEqual({ state: "unauthorized" });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("reports no_rules when the project has no active rule", async () => {
    useQueue.push([{ value: 0 }]); // active rules
    useQueue.push([{ value: 0 }]); // paused rules

    expect(await getFoundationViolationsPageAction("p1")).toEqual({ state: "no_rules", pausedRules: 0 });
  });

  it("reports unscanned when rules exist but the project was never captured", async () => {
    useQueue.push([{ value: 2 }]); // active rules
    useQueue.push([{ value: 1 }]); // paused rules
    useQueue.push([]); // no snapshots

    expect(await getFoundationViolationsPageAction("p1")).toEqual({
      state: "unscanned",
      activeRules: 2,
      pausedRules: 1,
    });
  });

  it("reports clean only once a capture exists", async () => {
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ value: 0 }]);
    useQueue.push([{ id: "snap1" }]);
    useQueue.push([]); // no open rows

    expect(await getFoundationViolationsPageAction("p1")).toEqual({
      state: "clean",
      activeRules: 1,
      pausedRules: 0,
      parkedByPausedRules: 0,
    });
  });

  it("does not hide a paused rule's breach behind a clean state", async () => {
    useQueue.push([{ value: 1 }]); // active rules
    useQueue.push([{ value: 2 }]); // paused rules
    useQueue.push([{ id: "snap1" }]);
    // The only open row belongs to a paused rule, so it is not listed as an
    // active breach - but the count still has to reach the page.
    useQueue.push([{ ...violation(), isActive: false }]);

    const result = await getFoundationViolationsPageAction("p1");

    expect(result).toEqual({
      state: "clean",
      activeRules: 1,
      pausedRules: 2,
      parkedByPausedRules: 1,
    });
  });

  it("lists the open breaches of active rules", async () => {
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ value: 0 }]);
    useQueue.push([{ id: "snap1" }]);
    useQueue.push([violation()]);

    const result = await getFoundationViolationsPageAction("p1");

    expect(result.state).toBe("violations");
    if (result.state !== "violations") throw new Error("expected violations");
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].detection.matchedFiles).toEqual(["config/secrets.ts"]);
    expect(result.violations[0].createdAt).toBe("2026-09-20T10:00:00.000Z");
    expect(result.parkedByPausedRules).toBe(0);
  });

  it("parks the breaches of paused rules and discloses the count", async () => {
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ id: "snap1" }]);
    useQueue.push([
      violation({ id: "v1" }),
      violation({ id: "v2", rule: "no .py files", isActive: false }),
    ]);

    const result = await getFoundationViolationsPageAction("p1");

    expect(result.state).toBe("violations");
    if (result.state !== "violations") throw new Error("expected violations");
    expect(result.violations.map((v) => v.id)).toEqual(["v1"]);
    expect(result.pausedRules).toBe(1);
    expect(result.parkedByPausedRules).toBe(1);
  });

  it("carries the cycle number and the detection anchor into the view", async () => {
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ value: 0 }]);
    useQueue.push([{ id: "snap1" }]);
    useQueue.push([violation({ cycle: 3, firstCommitSha: "first111", latestCommitSha: "last1111" })]);

    const result = await getFoundationViolationsPageAction("p1");

    if (result.state !== "violations") throw new Error("expected violations");
    expect(result.violations[0].cycle).toBe(3);
    expect(result.violations[0].detection.firstCommitSha).toBe("first111");
    expect(result.violations[0].detection.latestCommitSha).toBe("last1111");
  });

  it("reports no resolution for an open row rather than inventing one", async () => {
    useQueue.push([{ value: 1 }]);
    useQueue.push([{ value: 0 }]);
    useQueue.push([{ id: "snap1" }]);
    useQueue.push([violation()]);

    const result = await getFoundationViolationsPageAction("p1");

    if (result.state !== "violations") throw new Error("expected violations");
    expect(result.violations[0].resolution).toBeNull();
  });
});

describe("getFoundationClosedCyclesAction", () => {
  const closedViolation = (over: Record<string, unknown> = {}) => ({
    id: "c1",
    rule: "never commit api keys",
    status: "resolved",
    cycle: 1,
    verdict: "satisfied",
    method: "deterministic",
    summary: "committed a credential",
    matchedFiles: ["config/secrets.ts"],
    evidence: { examinedPaths: ["config/secrets.ts"] },
    commitSha: "abc1234",
    firstCommitSha: "abc1234",
    latestCommitSha: "abc1234",
    detectedAt: new Date("2026-09-20T10:00:00.000Z"),
    resolvedAt: new Date("2026-09-21T10:00:00.000Z"),
    resolvedBy: "current_state",
    resolutionMethod: "current_state",
    resolutionCommitSha: "def5678",
    resolutionNote: "The forbidden condition is absent.",
    resolutionEvidence: {
      mode: "full",
      ref: "refs/heads/main",
      verifiedCommit: "def5678def",
      verifiedTree: "tree123",
      ancestry: "descendant",
      detectionCommitSha: "abc1234",
      pathsExamined: 42,
      pathsSample: ["config/secrets.ts"],
      contentReads: 1,
      note: "The rule's forbidden condition is absent from the verified current state.",
      decidedAt: "2026-09-21T10:00:00.000Z",
    },
    commitMessage: "Add config",
    createdAt: new Date("2026-09-20T10:00:00.000Z"),
    isActive: true,
    ...over,
  });

  it("reports no access instead of an empty history that reads as compliant", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);

    expect(await getFoundationClosedCyclesAction("p1")).toEqual({ state: "unauthorized" });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("reports none without claiming the project is compliant", async () => {
    useQueue.push([]);

    expect(await getFoundationClosedCyclesAction("p1")).toEqual({ state: "none" });
  });

  it("projects an automatic resolution into its proof, not its verdict", async () => {
    useQueue.push([closedViolation()]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    const cycle = result.cycles[0];
    expect(cycle.status).toBe("resolved");
    // `resolution_method` is the authority for what a resolution means.
    expect(cycle.resolution?.method).toBe("current_state");
    expect(cycle.resolution?.automaticProof?.verifiedCommit).toBe("def5678def");
    expect(cycle.resolution?.automaticProof?.verifiedTree).toBe("tree123");
    expect(cycle.resolution?.automaticProof?.pathsExamined).toBe(42);
    expect(cycle.resolution?.humanProof).toBeNull();
    expect(cycle.detection.firstCommitSha).toBe("abc1234");
  });

  it("projects a human dismissal and never as a verification", async () => {
    useQueue.push([
      closedViolation({
        verdict: "violated",
        resolvedBy: "user:user1",
        resolutionMethod: "human_dismissed",
        resolutionCommitSha: null,
        resolutionNote: "The rule does not apply to this directory.",
        resolutionEvidence: {
          method: "human_dismissed",
          resolvedBy: "user:user1",
          reasonLength: 40,
          decidedAt: "2026-09-21T10:00:00.000Z",
        },
      }),
    ]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    const cycle = result.cycles[0];
    expect(cycle.resolution?.method).toBe("human_dismissed");
    expect(cycle.resolution?.humanProof?.resolvedBy).toBe("user:user1");
    expect(cycle.resolution?.humanProof?.reasonLength).toBe(40);
    // A human decision examined no tree, so no proof block is presented.
    expect(cycle.resolution?.automaticProof).toBeNull();
    expect(cycle.resolution?.resolutionCommitSha).toBeNull();
  });

  it("keeps a superseded row readable even though its rule row is gone", async () => {
    useQueue.push([
      closedViolation({
        status: "superseded",
        resolvedAt: null,
        resolvedBy: null,
        resolutionMethod: null,
        resolutionCommitSha: null,
        resolutionNote: null,
        resolutionEvidence: null,
        isActive: null,
      }),
    ]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    // The rule text stays on the row; only the foreign key was nulled.
    expect(result.cycles[0].rule).toBe("never commit api keys");
    expect(result.cycles[0].status).toBe("superseded");
    expect(result.cycles[0].isRuleActive).toBeNull();
    expect(result.cycles[0].resolution).toBeNull();
  });

  it("shows a proofless satisfied closure as closed rather than resolved", async () => {
    useQueue.push([
      closedViolation({
        status: "satisfied",
        verdict: "satisfied",
        resolvedAt: null,
        resolvedBy: null,
        resolutionMethod: null,
        resolutionEvidence: null,
      }),
    ]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    expect(result.cycles[0].status).toBe("satisfied");
    // No `resolution_method` means no resolution proof, whatever the verdict says.
    expect(result.cycles[0].resolution).toBeNull();
  });

  it("refuses to describe a resolution method it does not know", async () => {
    useQueue.push([closedViolation({ resolutionMethod: "vibes" })]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    // Guessing from the verdict here would present an unknown authority as a
    // verified or human resolution.
    expect(result.cycles[0].resolution).toBeNull();
  });

  it("discloses a truncation instead of presenting a capped list as complete", async () => {
    useQueue.push(Array.from({ length: 101 }, (_, i) => closedViolation({ id: `c${i}` })));

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    expect(result.truncated).toBe(true);
    expect(result.cycles).toHaveLength(100);
  });

  it("does not truncate a list that fits", async () => {
    useQueue.push([closedViolation()]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    expect(result.truncated).toBe(false);
  });

  it("includes the closed cycles of a paused rule, which the open list parks", async () => {
    useQueue.push([closedViolation({ isActive: false })]);

    const result = await getFoundationClosedCyclesAction("p1");

    if (result.state !== "cycles") throw new Error("expected cycles");
    expect(result.cycles).toHaveLength(1);
  });
});

describe("getFoundationLifecycleAction", () => {
  const event = (over: Record<string, unknown> = {}) => ({
    id: "e1",
    cycle: 1,
    event: "detected",
    method: "deterministic",
    note: "The rule was breached.",
    commitSha: "abc1234",
    createdAt: new Date("2026-09-20T10:00:00.000Z"),
    ...over,
  });

  it("authorizes the violation's own project, not a caller-supplied one", async () => {
    useQueue.push([{ id: "v1", projectId: "p-owned" }]);
    useQueue.push([event()]);

    await getFoundationLifecycleAction("v1");

    // The only authorization question asked is about the row's project.
    expect(getProjectWithAccess).toHaveBeenCalledWith("user1", "p-owned");
  });

  it("refuses a violation from another project without reading its events", async () => {
    useQueue.push([{ id: "v1", projectId: "p-other" }]);
    getProjectWithAccess.mockResolvedValueOnce(null);

    expect(await getFoundationLifecycleAction("v1")).toEqual({ state: "unauthorized" });
    // Exactly one query was issued: the row lookup that learned which project
    // owns the violation. The event read must never happen for a cycle the
    // caller cannot access, or its existence would be observable.
    expect(dbMock.select).toHaveBeenCalledTimes(1);
  });

  it("refuses a violation id that does not exist, without confirming or denying", async () => {
    useQueue.push([]);

    expect(await getFoundationLifecycleAction("missing")).toEqual({ state: "unauthorized" });
    expect(getProjectWithAccess).not.toHaveBeenCalled();
  });

  it("returns the trail of one cycle in order", async () => {
    useQueue.push([{ id: "v1", projectId: "p1" }]);
    useQueue.push([
      event({ id: "e1", event: "detected" }),
      event({ id: "e2", event: "resolution_attempted", note: "The breach is still present." }),
      event({ id: "e3", event: "resolved", method: "human", note: "Fixed by hand." }),
    ]);

    const result = await getFoundationLifecycleAction("v1");

    if (result.state !== "events") throw new Error("expected events");
    expect(result.events.map((e) => e.event)).toEqual([
      "detected",
      "resolution_attempted",
      "resolved",
    ]);
    expect(result.events[1].note).toBe("The breach is still present.");
  });

  it("keeps a reopen distinguishable from a first detection", async () => {
    useQueue.push([{ id: "v1", projectId: "p1" }]);
    useQueue.push([
      event({ id: "e1", event: "reopened", cycle: 2, note: "The rule was breached again." }),
      event({ id: "e2", event: "detected", cycle: 2 }),
    ]);

    const result = await getFoundationLifecycleAction("v1");

    if (result.state !== "events") throw new Error("expected events");
    expect(result.events[0].event).toBe("reopened");
    expect(result.events[0].cycle).toBe(2);
  });

  it("reports a cycle with no events instead of failing", async () => {
    useQueue.push([{ id: "v1", projectId: "p1" }]);
    useQueue.push([]);

    expect(await getFoundationLifecycleAction("v1")).toEqual({ state: "none" });
  });

  it("does not return the raw evidence column to the client", async () => {
    useQueue.push([{ id: "v1", projectId: "p1" }]);
    useQueue.push([event()]);

    const result = await getFoundationLifecycleAction("v1");

    if (result.state !== "events") throw new Error("expected events");
    // The stored jsonb holds the raw detection record and the raw proof; the
    // cycle view already projects both, so the trail carries neither.
    expect(Object.keys(result.events[0])).not.toContain("evidence");
  });

  it("reads events within the violation's own project, not only by violation id", async () => {
    useQueue.push([{ id: "v1", projectId: "p-owned" }]);
    useQueue.push([event()]);

    await getFoundationLifecycleAction("v1");

    // A globally unique violation id would be enough for one project, but the
    // events table is project-scoped everywhere else. Filtering on the project
    // the row actually belongs to keeps a mis-scoped event row unreadable rather
    // than relying on the id alone.
    const eventRead = whereArgs[1];
    const fragments: string[] = [];
    (function walk(node: unknown): void {
      if (node == null) return;
      if (typeof node === "string") {
        fragments.push(node);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node === "object" && "queryChunks" in node) {
        walk((node as { queryChunks: unknown[] }).queryChunks);
        return;
      }
      if (typeof node === "object" && "value" in node) {
        fragments.push(String((node as { value: unknown }).value));
      }
    })(eventRead);

    expect(fragments).toContain("foundation_violation_events.violation_id");
    expect(fragments).toContain("foundation_violation_events.project_id");
    expect(fragments).toContain("p-owned");
  });

  it("does not display a stored event the writers no longer produce", async () => {
    useQueue.push([{ id: "v1", projectId: "p1" }]);
    useQueue.push([event({ event: "auto_resolved_by_vibes" })]);

    const result = await getFoundationLifecycleAction("v1");

    if (result.state !== "events") throw new Error("expected events");
    // Coercing an unrecognised event into `detected` would invent a first
    // detection that was never recorded; coercing it into `resolved` would be
    // worse. It stays unrecognised and the note is still shown.
    expect(result.events[0].event).toBe("unknown");
  });
});
