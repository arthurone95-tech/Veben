import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addFoundationRuleAction,
  deleteFoundationRuleAction,
  getFoundationRulesAction,
  getFoundationViolationsPageAction,
  toggleFoundationRuleAction,
} from "@/lib/actions/foundation";

const { useQueue, dbMock, requireUserId, getProjectWithAccess, revalidatePath } = vi.hoisted(() => {
  const useQueue: unknown[][] = [];
  const qchain = () => {
    type Chain = {
      from: () => Chain;
      leftJoin: () => Chain;
      where: () => Chain;
      orderBy: () => Chain;
      limit: () => Chain;
      then: (resolve: (v: unknown) => void) => void;
    };
    const q: Chain = {
      from: () => q,
      leftJoin: () => q,
      where: () => q,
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
  };
  return {
    useQueue,
    dbMock,
    requireUserId: vi.fn((_userId?: unknown) => Promise.resolve("user1")),
    getProjectWithAccess: vi.fn(
      (_userId: string, _projectId: string): Promise<{ project: { id: string }; workspaceId: string } | null> =>
        Promise.resolve({ project: { id: "p1" }, workspaceId: "ws1" }),
    ),
    revalidatePath: vi.fn((_path: string) => undefined),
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
    commitSha: "foundation_violations.commit_sha",
    createdAt: "foundation_violations.created_at",
  },
  snapshots: { id: "snapshots.id", projectId: "snapshots.project_id" },
}));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("next/cache", () => ({ revalidatePath }));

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
    useQueue.push([]); // open violations -> superseded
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
});

describe("getFoundationViolationsPageAction", () => {
  const violation = (over: Record<string, unknown> = {}) => ({
    id: "v1",
    rule: "never commit api keys",
    verdict: "violated",
    method: "deterministic",
    summary: "committed a credential",
    matchedFiles: ["config/secrets.ts"],
    commitSha: "abc1234",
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
    expect(result.violations[0].matchedFiles).toEqual(["config/secrets.ts"]);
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
});
