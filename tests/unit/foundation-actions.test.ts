import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addFoundationRuleAction,
  deleteFoundationRuleAction,
  getFoundationRulesAction,
  toggleFoundationRuleAction,
} from "@/lib/actions/foundation";

const { useQueue, dbMock, requireUserId, getProjectWithAccess, revalidatePath } = vi.hoisted(() => {
  const useQueue: unknown[][] = [];
  const qchain = () => {
    type Chain = {
      from: () => Chain;
      where: () => Chain;
      orderBy: () => Chain;
      limit: () => Chain;
      then: (resolve: (v: unknown) => void) => void;
    };
    const q: Chain = {
      from: () => q,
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
vi.mock("@/lib/db/schema", () => ({
  foundations: {},
  foundationViolations: {},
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

describe("getFoundationRulesAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useQueue.length = 0;
  });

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
  beforeEach(() => {
    vi.clearAllMocks();
  });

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
  it("supersedes open violations, then deletes the rule", async () => {
    useQueue.push([RULE]);
    useQueue.push([]); // violation update
    useQueue.push([]); // rule delete

    const result = await deleteFoundationRuleAction("r1");

    expect(result).toEqual({ ok: true });
    expect(dbMock.update).toHaveBeenCalledTimes(1);
    expect(dbMock.delete).toHaveBeenCalledTimes(1);
    const setSpy = dbMock.update.mock.results[0].value.set;
    expect(setSpy.mock.calls[0][0]).toEqual({ status: "superseded", foundationId: null });
    expect(revalidatePath).toHaveBeenCalled();
  });
});