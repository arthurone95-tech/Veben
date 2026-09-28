import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression cover for the two retrieval defects found in manual Test 14:
 *  - the commit join was scoped by sha only, so one violation fanned out into
 *    duplicate rows when two projects shared a repository;
 *  - the dashboard list was capped at 8 with no way to see the rest.
 */
const { useQueue, calls, dbMock, requireUserId, getProjectWithAccess } = vi.hoisted(() => {
  const useQueue: unknown[][] = [];
  const calls: {
    leftJoins: { table: unknown; condition: unknown }[];
    limits: number[];
    wheres: unknown[];
  } = { leftJoins: [], limits: [], wheres: [] };

  const thenable = () => ({
    then: (resolve: (v: unknown) => void) => resolve(useQueue.shift() ?? []),
  });

  const chain = () => {
    const q: Record<string, unknown> = {};
    q.from = () => q;
    q.innerJoin = () => q;
    q.orderBy = () => q;
    q.where = (c: unknown) => {
      calls.wheres.push(c);
      return q;
    };
    q.leftJoin = (table: unknown, condition: unknown) => {
      // The violation query joins both the rule table (active filter) and the
      // commits table (evidence), so every join is recorded with its table.
      calls.leftJoins.push({ table, condition });
      return q;
    };
    q.limit = (n: number) => {
      calls.limits.push(n);
      return thenable();
    };
    q.then = (resolve: (v: unknown) => void) => resolve(useQueue.shift() ?? []);
    return q;
  };

  return {
    useQueue,
    calls,
    dbMock: { select: vi.fn(() => chain()) },
    requireUserId: vi.fn(() => Promise.resolve("user1")),
    getProjectWithAccess: vi.fn(
      (): Promise<{ project: { id: string }; workspaceId: string } | null> =>
        Promise.resolve({ project: { id: "p1" }, workspaceId: "ws1" }),
    ),
  };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => {
  // Column-shaped stubs so the assertions can inspect which columns a query
  // predicate actually references.
  const col = (name: string) => ({ name, table: { __table: name } });
  return {
    commits: { sha: col("sha"), projectId: col("projectId"), message: col("message") },
    connectorCredentials: { provider: col("provider"), workspaceId: col("workspaceId") },
    deviations: {
      id: col("id"),
      score: col("score"),
      thresholdExceeded: col("thresholdExceeded"),
      method: col("method"),
      snapshotId: col("snapshotId"),
    },
    foundations: { id: col("id"), isActive: col("isActive"), projectId: col("projectId") },
    foundationViolations: {
      id: col("id"),
      projectId: col("projectId"),
      foundationId: col("foundationId"),
      status: col("status"),
      rule: col("rule"),
      verdict: col("verdict"),
      method: col("method"),
      summary: col("summary"),
      matchedFiles: col("matchedFiles"),
      commitSha: col("commitSha"),
      createdAt: col("createdAt"),
    },
    snapshots: { id: col("id"), capturedAt: col("capturedAt"), projectId: col("projectId") },
  };
});
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("@/lib/db/blueprint-utils", () => ({ getLatestBlueprint: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@/lib/db/upserts", () => ({ upsertCommits: vi.fn() }));
vi.mock("@/lib/engine/foundation", () => ({ scanFoundationSafely: vi.fn() }));
vi.mock("@/lib/engine/foundation-evidence", () => ({
  FOUNDATION_COMMIT_WINDOW: 25,
  buildFoundationEvidence: vi.fn(() =>
    Promise.resolve({ scannableCommits: [], changedFilesBySha: new Map(), detailFailures: [] }),
  ),
}));
vi.mock("@/lib/connectors/github", () => ({ githubConnector: {}, fetchGitHubCommitDetail: vi.fn() }));
vi.mock("@/lib/connectors/credentials", () => ({ decryptSecret: vi.fn() }));
vi.mock("@/lib/connectors/schemas", () => ({ GitHubRepoUrlSchema: {} }));
vi.mock("@/lib/connectors/errors", () => ({ friendlyProviderMessage: vi.fn() }));
vi.mock("@/lib/analytics/server", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getDriftAction } from "@/lib/actions/sync";

type SqlNode = {
  name?: string;
  table?: unknown;
  value?: unknown;
  queryChunks?: unknown[];
};

function collect(node: unknown, columns: string[], params: unknown[]): void {
  if (node === null || node === undefined) return;
  if (typeof node !== "object") {
    params.push(node);
    return;
  }
  const n = node as SqlNode;
  if (typeof n.name === "string" && n.table) columns.push(n.name);
  if (n.value !== undefined) params.push(n.value);
  if (Array.isArray(n.queryChunks)) n.queryChunks.forEach((c) => collect(c, columns, params));
}

function commitJoinColumns(): string[] {
  // The violation query left-joins the rule table (to exclude paused rules) and
  // the commits table (for the message). The commit join is the one whose
  // condition references the `sha` column.
  const columns: string[] = [];
  for (const join of calls.leftJoins) {
    const perJoin: string[] = [];
    collect(join.condition, perJoin, []);
    if (perJoin.includes("sha")) return perJoin;
  }
  return columns;
}

function whereParams(index: number): unknown[] {
  const params: unknown[] = [];
  collect(calls.wheres[index], [], params);
  return params;
}

function violationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "v1",
    rule: "The project must be written in TypeScript only.",
    verdict: "violated",
    method: "deterministic",
    summary: "example.py is not TypeScript.",
    matchedFiles: ["example.py"],
    commitSha: "abc1234",
    commitMessage: "add example",
    createdAt: new Date("2026-09-20T10:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  useQueue.length = 0;
  calls.limits.length = 0;
  calls.wheres.length = 0;
  calls.leftJoins.length = 0;
  vi.clearAllMocks();
});

describe("getDriftAction Foundation violation retrieval", () => {
  it("renders one alert per violation when the commit join returns the same violation twice", async () => {
    // Two projects on one repository each store commit abc1234, so the old
    // sha-only join produced the same violation row twice.
    useQueue.push([], [], [violationRow(), violationRow()], [{ value: "1" }]);

    const view = await getDriftAction("p1");

    expect(view.violations).toHaveLength(1);
    expect(view.violations[0].rule).toContain("TypeScript only");
  });

  it("keeps distinct Foundation rules as separate alerts", async () => {
    useQueue.push(
      [],
      [],
      [
        violationRow({ id: "v1", rule: "The project must be written in TypeScript only." }),
        violationRow({ id: "v2", rule: "Do not commit raw credentials." }),
      ],
      [{ value: "2" }],
    );

    const view = await getDriftAction("p1");

    expect(view.violations.map((v) => v.rule)).toEqual([
      "The project must be written in TypeScript only.",
      "Do not commit raw credentials.",
    ]);
  });

  it("keeps a rule breached by several files as one alert with its evidence", async () => {
    useQueue.push(
      [],
      [],
      [
        violationRow({
          id: "v1",
          rule: "The project must be written in TypeScript only.",
          matchedFiles: ["test.txt", "example.py", "bad-script.js"],
        }),
      ],
      [{ value: "1" }],
    );

    const view = await getDriftAction("p1");

    expect(view.violations).toHaveLength(1);
    expect(view.violations[0].matchedFiles).toEqual(["test.txt", "example.py", "bad-script.js"]);
  });

  it("constrains the commit join by sha AND project_id", async () => {
    useQueue.push([], [], [], [{ value: "0" }]);

    await getDriftAction("p1");

    expect(commitJoinColumns()).toContain("sha");
    expect(commitJoinColumns()).toContain("projectId");
  });

  it("caps the dashboard preview at 8 but reports the true distinct total", async () => {
    useQueue.push([], [], [violationRow()], [{ value: "20" }]);

    const view = await getDriftAction("p1");

    expect(calls.limits).toContain(8);
    expect(view.violationsTotal).toBe(20);
  });

  it("counts distinct open violations, not duplicated join rows", async () => {
    useQueue.push([], [], [violationRow(), violationRow(), violationRow()], [{ value: "1" }]);

    const view = await getDriftAction("p1");

    expect(view.violations).toHaveLength(1);
    expect(view.violationsTotal).toBe(1);
  });

  it("scopes both the preview list and the total to the project and to open rows", async () => {
    useQueue.push([], [], [], [{ value: "0" }]);

    await getDriftAction("p1");

    const listParams = whereParams(2);
    const totalParams = whereParams(3);
    for (const params of [listParams, totalParams]) {
      expect(params).toContain("p1");
      expect(params).toContain("open");
    }
  });

  it("returns an empty, zeroed view when the caller has no access to the project", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);

    const view = await getDriftAction("other-project");

    expect(view.violations).toEqual([]);
    expect(view.violationsTotal).toBe(0);
  });
});
