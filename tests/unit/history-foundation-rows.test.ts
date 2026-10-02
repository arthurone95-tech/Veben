import { beforeEach, describe, expect, it, vi } from "vitest";

const { useQueue, whereArgs, dbMock, requireUserId, getProjectWithAccess } = vi.hoisted(() => {
  const useQueue: unknown[][] = [];
  const whereArgs: unknown[] = [];
  const qchain = () => {
    type Chain = {
      from: () => Chain;
      leftJoin: () => Chain;
      innerJoin: () => Chain;
      where: (condition?: unknown) => Chain;
      orderBy: () => Chain;
      limit: () => Chain;
      then: (resolve: (v: unknown) => void) => void;
    };
    const q: Chain = {
      from: () => q,
      leftJoin: () => q,
      innerJoin: () => q,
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
  return {
    useQueue,
    whereArgs,
    dbMock: { select: vi.fn(() => qchain()) },
    requireUserId: vi.fn((): Promise<string> => Promise.resolve("user1")),
    getProjectWithAccess: vi.fn(
      (): Promise<{ project: { id: string }; workspaceId: string } | null> =>
        Promise.resolve({ project: { id: "p1" }, workspaceId: "ws1" }),
    ),
  };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));

vi.mock("@/lib/db/schema", () => ({
  revisions: {
    id: "revisions.id",
    projectId: "revisions.project_id",
    title: "revisions.title",
    reason: "revisions.reason",
    newContent: "revisions.new_content",
    snapshotId: "revisions.snapshot_id",
    createdAt: "revisions.created_at",
  },
  blueprints: {
    id: "blueprints.id",
    projectId: "blueprints.project_id",
    version: "blueprints.version",
  },
  snapshots: { commitSha: "snapshots.commit_sha" },
  inspections: {
    id: "inspections.id",
    projectId: "inspections.project_id",
    title: "inspections.title",
    summary: "inspections.summary",
    createdAt: "inspections.created_at",
  },
  deviations: {
    id: "deviations.id",
    projectId: "deviations.project_id",
    score: "deviations.score",
    snapshotId: "deviations.snapshot_id",
    createdAt: "deviations.created_at",
  },
  foundationViolations: {
    id: "foundation_violations.id",
    projectId: "foundation_violations.project_id",
    rule: "foundation_violations.rule",
    commitSha: "foundation_violations.commit_sha",
    verdict: "foundation_violations.verdict",
    method: "foundation_violations.method",
    summary: "foundation_violations.summary",
    status: "foundation_violations.status",
    resolutionMethod: "foundation_violations.resolution_method",
    resolvedBy: "foundation_violations.resolved_by",
    createdAt: "foundation_violations.created_at",
  },
  commits: {
    sha: "commits.sha",
    projectId: "commits.project_id",
    message: "commits.message",
    author: "commits.author",
    createdAt: "commits.created_at",
  },
}));

const { getProjectHistoryAction } = await import("@/lib/actions/history");

const RULE = "Do not commit raw credentials.";

function row(over: Record<string, unknown> = {}) {
  return {
    id: "v1",
    rule: RULE,
    commitSha: "aaaaaaa",
    verdict: "violated",
    method: "deterministic",
    summary: "A credential literal was committed.",
    status: "open",
    resolutionMethod: null,
    resolvedBy: null,
    createdAt: new Date("2026-09-20T10:00:00.000Z"),
    ...over,
  };
}

/** Runs the action with empty revisions, inspections, deviations and commits. */
async function foundationFeed(rows: Record<string, unknown>[]) {
  useQueue.length = 0;
  whereArgs.length = 0;
  useQueue.push([]); // revisions
  useQueue.push([]); // inspections
  useQueue.push([]); // deviations
  useQueue.push(rows); // foundation violations
  useQueue.push([]); // commits
  return getProjectHistoryAction("p1");
}

function foundationOnly(result: Awaited<ReturnType<typeof getProjectHistoryAction>>) {
  return result.filter((e) => e.type === "foundation");
}

beforeEach(() => {
  vi.clearAllMocks();
  useQueue.length = 0;
  whereArgs.length = 0;
});

describe("getProjectHistoryAction Foundation rows", () => {
  it("returns nothing when the user has no access", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);
    expect(await getProjectHistoryAction("p1")).toEqual([]);
  });

  it("includes a closed cycle, not only an open one", async () => {
    const result = await foundationFeed([
      row({ id: "v1", status: "resolved", resolutionMethod: "current_state" }),
    ]);

    // The previous filter was `status = 'open'`, so every resolution and every
    // supersession was invisible in the unified feed.
    expect(foundationOnly(result)).toHaveLength(1);
  });

  it("lets the resolution method, not the verdict, describe an automatic resolution", async () => {
    const result = await foundationFeed([
      row({ status: "resolved", verdict: "satisfied", resolutionMethod: "current_state" }),
    ]);

    const entry = foundationOnly(result)[0];
    expect(entry.title).toBe(`Foundation violation resolved: ${RULE}`);
    expect(entry.description).toBe("Resolved by verifying the repository's current state.");
  });

  it("never presents a human resolution as a machine verification", async () => {
    const result = await foundationFeed([
      row({ status: "resolved", verdict: "violated", resolutionMethod: "human" }),
    ]);

    const entry = foundationOnly(result)[0];
    // `verdict` stays `violated` for a human resolution, so a description built
    // from it would either call this a breach or imply a verification.
    expect(entry.description).toBe(
      "Resolved by an authorized user. No repository state was machine-verified.",
    );
    // The only claim about verification is its absence; the positive phrasing
    // used for an automatic resolution must not appear here.
    expect(entry.description).not.toMatch(/verifying the repository/i);
  });

  it("describes a dismissal as a wrong detection", async () => {
    const result = await foundationFeed([
      row({ status: "resolved", verdict: "violated", resolutionMethod: "human_dismissed" }),
    ]);

    expect(foundationOnly(result)[0].description).toMatch(/false positive/i);
  });

  it("admits when it cannot say how a cycle closed", async () => {
    const result = await foundationFeed([row({ status: "resolved", resolutionMethod: null })]);

    // A missing method must not be read as either an automatic or a human one.
    expect(foundationOnly(result)[0].description).toBe(
      "Closed. Veben could not read how this cycle was closed.",
    );
  });

  it("names a proofless earlier close as unproven", async () => {
    const result = await foundationFeed([row({ status: "satisfied", resolutionMethod: null })]);

    expect(foundationOnly(result)[0].description).toMatch(/No verification proof/i);
  });

  it("does not call a superseded rule a violation", async () => {
    const result = await foundationFeed([row({ status: "superseded" })]);

    const entry = foundationOnly(result)[0];
    expect(entry.title).toBe(`Foundation rule removed: ${RULE}`);
    expect(entry.title).not.toMatch(/violation/i);
  });

  it("keeps the detection summary for an open row", async () => {
    const result = await foundationFeed([row()]);

    const entry = foundationOnly(result)[0];
    expect(entry.title).toBe(`Foundation violation: ${RULE}`);
    expect(entry.description).toBe("A credential literal was committed.");
  });

  it("restricts the read to the project's own statuses", async () => {
    await foundationFeed([row()]);

    // `whereArgs` index 3 is the Foundation query: project scope plus the
    // status allow-list.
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
    })(whereArgs[3]);

    expect(fragments).toContain("foundation_violations.project_id");
    expect(fragments).toContain("p1");
    for (const status of ["open", "resolved", "superseded", "satisfied"]) {
      expect(fragments).toContain(status);
    }
  });
});
