import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  evaluateFoundationRules,
  extractKeywords,
  matchFoundationRule,
  scanFoundationSafely,
} from "@/lib/engine/foundation";

const { dbMock, selectQueue, insertChain } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const thenable = () => ({
    limit: () => selectQueue.shift() ?? [],
    then: (resolve: (v: unknown) => void) => resolve(selectQueue.shift() ?? []),
  });
  const insertChain = {
    onConflictDoNothing: vi.fn(() => ({
      returning: () => selectQueue.shift() ?? [],
    })),
  };
  const dbMock = {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => thenable()) })) })),
    insert: vi.fn(() => ({ values: vi.fn(() => insertChain) })),
  };
  return { dbMock, selectQueue, insertChain };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  foundations: {},
  foundationViolations: {},
  projects: {},
  workspaces: {},
  snapshots: {},
}));
vi.mock("@/lib/supabase/admin", () => ({
  getUserEmailById: vi.fn(async () => "owner@example.com"),
}));
vi.mock("@/lib/email/templates", () => ({
  sendSystemAlertEmail: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/utils/app-url", () => ({ getAppUrl: () => "https://veben.app" }));

import {
  sendSystemAlertEmail,
} from "@/lib/email/templates";
import { getUserEmailById } from "@/lib/supabase/admin";

const ACTIVE_RULE = {
  id: "r1",
  projectId: "p1",
  rule: "never commit api keys",
  isActive: true,
  createdAt: new Date(),
};

const COMMITS = [
  { sha: "abc123", message: "Add API KEYS to config", changedFiles: ["lib/api-keys.ts", "src/app.ts"] },
];

describe("extractKeywords", () => {
  it("tokenizes, lowercases, and drops stopwords and short tokens", () => {
    expect(extractKeywords("Never commit API keys")).toEqual(["commit", "api", "keys"]);
    expect(extractKeywords("must never be offline-first")).toEqual(["offline", "first"]);
  });

  it("returns an empty list when only stopwords and short tokens remain", () => {
    expect(extractKeywords("and the be to it")).toEqual([]);
  });
});

describe("matchFoundationRule", () => {
  it("matches the commit message case-insensitively", () => {
    const matches = matchFoundationRule("api keys", "Refactor API KEYS handling", []);
    expect(matches).toEqual([{ kind: "message", matched: "Refactor API KEYS handling" }]);
  });

  it("matches a changed-file path for the rule keywords", () => {
    const matches = matchFoundationRule("api keys", "chore: cleanup", ["lib/api-keys.ts"]);
    expect(matches).toEqual([{ kind: "path", matched: "lib/api-keys.ts" }]);
  });

  it("reports both a message and a path match when both hit", () => {
    const matches = matchFoundationRule("api keys", "Add API keys", ["lib/api-keys.ts"]);
    expect(matches).toHaveLength(2);
  });

  it("returns no matches when nothing hits", () => {
    expect(matchFoundationRule("api keys", "chore: typo", ["src/app.ts"])).toEqual([]);
  });
});

describe("evaluateFoundationRules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
  });

  it("does nothing without commits", async () => {
    const result = await evaluateFoundationRules("p1", []);
    expect(result).toEqual({ violations: 0 });
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("does nothing without active rules", async () => {
    selectQueue.push([]);
    const result = await evaluateFoundationRules("p1", COMMITS);
    expect(result).toEqual({ violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("inserts a violation per match and dedupes via onConflictDoNothing", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([{ id: "v1" }, { id: "v2" }]);

    const result = await evaluateFoundationRules("p1", COMMITS, "snap1");

    expect(result).toEqual({ violations: 2 });
    expect(dbMock.insert).toHaveBeenCalledTimes(1);
    expect(insertChain.onConflictDoNothing).toHaveBeenCalled();
    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy).toHaveBeenCalled();
    expect(valuesSpy.mock.calls[0][0]).toHaveLength(2);
  });
});

describe("scanFoundationSafely", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
  });

  it("swallows engine failures so callers are never blocked", async () => {
    dbMock.select.mockImplementationOnce(() => {
      throw new Error("db down");
    });

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: false, violations: 0 });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("emails the workspace owner when new violations are inserted", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([{ id: "v1" }]);
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 1 });
    expect(getUserEmailById).toHaveBeenCalledWith("u1");
    expect(sendSystemAlertEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner@example.com",
        title: "Foundation policy violation detected",
        actionUrl: "https://veben.app/drift?project=p1",
      }),
    );
  });

  it("uses the singular summary for a single violation", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([{ id: "v1" }]);
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    await scanFoundationSafely("p1", COMMITS);

    expect(sendSystemAlertEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: expect.stringContaining("1 new Foundation violation"),
      }),
    );
  });

  it("does not email when nothing new was inserted", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([]);

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 0 });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("stays silent and does not throw when the owner email is unavailable", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([{ id: "v1" }]);
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(getUserEmailById).mockResolvedValueOnce(null);

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("never lets an email failure affect the scan result", async () => {
    selectQueue.push([ACTIVE_RULE]);
    selectQueue.push([{ id: "v1" }]);
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(sendSystemAlertEmail).mockRejectedValueOnce(new Error("resend down"));

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
  });
});