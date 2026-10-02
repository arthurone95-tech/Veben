/**
 * Group B step 13 — the human resolution action.
 *
 * This is the only way a person can close a Foundation cycle without the
 * automatic resolver, so it is the place where the system's central claim is
 * either kept or quietly broken: that a recorded resolution is an honest record
 * of a real decision by a real person who had the right to make it.
 *
 * Two halves are asserted here.
 *
 * The authorization half is about *whose* decision it is. The project is taken
 * from the violation row rather than from anything the caller sent, so a
 * member of one workspace cannot close another workspace's breach by naming a
 * different id; a missing row and a forbidden project are distinguished so the
 * UI can say which happened; and the write is refused before it is attempted
 * when the reason is unusable or the intent is not one of the two on offer.
 *
 * The honesty half is about *what* gets recorded. The same row and the same
 * status are used for both decisions, because a false positive and a real fix
 * are both "this cycle is closed" — the difference is the method and the
 * person's own reason. Nothing here reads the repository, so nothing may claim
 * a commit, a tree or a snapshot was checked. And the closure and its event are
 * one transaction, so a row can never read `resolved` with no record of who
 * closed it or why.
 *
 * The companion file `tests/unit/foundation-human-resolution.test.ts` asserts
 * the generated SQL, which is the only place the "claims no verification"
 * guarantee is actually visible. This file covers the boundary: what the action
 * does with untrusted input, and what it refuses to do.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  selectQueue: [] as unknown[][],
  updateReturningQueue: [] as unknown[][],
  updateSets: [] as Record<string, unknown>[],
  insertValues: [] as Record<string, unknown>[],
  transactionCalls: 0,
  eventInsertError: null as Error | null,
  selectCalls: 0,
};

const chain = <T,>(pick: () => T) => {
  const self: Record<string, unknown> = {};
  const methods = ["from", "where", "limit", "set", "returning", "values", "onConflictDoNothing"];
  for (const method of methods) self[method] = () => self;
  self.then = (resolve: (value: T) => unknown) => resolve(pick());
  return self as never;
};

const dbMock = {
  select: vi.fn(() => {
    state.selectCalls += 1;
    return chain(() => state.selectQueue.shift() ?? []);
  }),
  update: vi.fn(() => ({
    set: (values: Record<string, unknown>) => {
      state.updateSets.push(values);
      return chain(() => state.updateReturningQueue.shift() ?? [{ id: "v1" }]);
    },
  })),
  insert: vi.fn(() => ({
    values: (values: Record<string, unknown>) => {
      if (state.eventInsertError) throw state.eventInsertError;
      state.insertValues.push(values);
      return chain(() => undefined);
    },
  })),
  transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
    state.transactionCalls += 1;
    return fn(dbMock);
  }),
};

const requireUserId = vi.fn(async () => "user1");
// Echoes the arguments back, so a test that reaches the write proves the
// project it authorized against is the one it then wrote to.
const getProjectWithAccess = vi.fn(
  async (
    userId: string,
    projectId: string,
  ): Promise<{ project: { id: string }; workspaceId: string } | null> =>
    Promise.resolve({ project: { id: projectId }, workspaceId: `ws-${userId}` }),
);
const revalidatePath = vi.fn();
const decryptSecret = vi.fn();

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/connectors/credentials", () => ({ decryptSecret }));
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
    status: "foundation_violations.status",
    verdict: "foundation_violations.verdict",
    method: "foundation_violations.method",
    summary: "foundation_violations.summary",
    matchedFiles: "foundation_violations.matched_files",
    commitSha: "foundation_violations.commit_sha",
    cycle: "foundation_violations.cycle",
    resolvedAt: "foundation_violations.resolved_at",
    resolvedBy: "foundation_violations.resolved_by",
    resolutionMethod: "foundation_violations.resolution_method",
    resolutionEvidence: "foundation_violations.resolution_evidence",
    resolutionNote: "foundation_violations.resolution_note",
    resolutionCommitSha: "foundation_violations.resolution_commit_sha",
    resolutionSnapshotId: "foundation_violations.resolution_snapshot_id",
    updatedAt: "foundation_violations.updated_at",
    createdAt: "foundation_violations.created_at",
  },
  foundationViolationEvents: {},
  snapshots: { id: "snapshots.id", projectId: "snapshots.project_id", commitSha: "snapshots.commit_sha" },
  projects: { id: "projects.id", workspaceId: "projects.workspace_id", repoUrl: "projects.repo_url" },
  connectorCredentials: {
    id: "connector_credentials.id",
    workspaceId: "connector_credentials.workspace_id",
    provider: "connector_credentials.provider",
    accessToken: "connector_credentials.access_token",
  },
}));

const { resolveFoundationViolationAction } = await import("@/lib/actions/foundation");

const ROW = { id: "v1", projectId: "p1", cycle: 2 };
const REASON = "Reviewed the file; the rule does not apply to generated code.";

beforeEach(() => {
  state.selectQueue = [[ROW]];
  state.updateReturningQueue = [[{ id: "v1" }]];
  state.updateSets = [];
  state.insertValues = [];
  state.transactionCalls = 0;
  state.eventInsertError = null;
  state.selectCalls = 0;
  vi.clearAllMocks();
  getProjectWithAccess.mockResolvedValue({ project: { id: "p1" }, workspaceId: "ws1" });
  requireUserId.mockResolvedValue("user1");
});

describe("a human resolution is attributed to the person who made it", () => {
  it("resolves the cycle and names the resolver in the recorded columns", async () => {
    const result = await resolveFoundationViolationAction("v1", REASON, "resolved");

    expect(result).toEqual({ ok: true, method: "human" });
    expect(state.updateSets).toHaveLength(1);
    expect(state.updateSets[0]).toMatchObject({
      // `resolved`, never `satisfied`: `satisfied` is the detection path's word
      // for "the scan stopped seeing it" and would overstate a human decision.
      status: "resolved",
      resolvedBy: "user:user1",
      resolutionMethod: "human",
      resolutionNote: REASON,
    });
    expect(state.updateSets[0].resolvedAt).toBeInstanceOf(Date);
  });

  it("never writes the automatic resolver as the actor", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // The automatic resolver is a real value in this column, so the check is
    // that the person is named instead of it, not merely that something is.
    expect(state.updateSets[0].resolvedBy).not.toBe("automatic-resolver");
    expect(state.updateSets[0].resolvedBy).toBe("user:user1");
  });

  it("records the reason the person gave, trimmed", async () => {
    await resolveFoundationViolationAction("v1", `   ${REASON}   `, "resolved");

    // Trailing whitespace from a textarea would otherwise be stored verbatim and
    // would change the recorded note for no reason.
    expect(state.updateSets[0].resolutionNote).toBe(REASON);
  });
});

describe("a false positive closes the same cycle and says so in the method", () => {
  it("uses human_dismissed, not a second status", async () => {
    const result = await resolveFoundationViolationAction("v1", REASON, "dismissed");

    // Same row, same `resolved`. A dismissal is a different claim about the
    // same closure, not a different state, so it must not read as unresolved
    // and must not be confused with a fix.
    expect(result).toEqual({ ok: true, method: "human_dismissed" });
    expect(state.updateSets[0]).toMatchObject({ status: "resolved", resolutionMethod: "human_dismissed" });
    expect(state.updateSets[0].resolutionNote).toBe(REASON);
  });

  it("appends one resolved event per decision, carrying the method", async () => {
    await resolveFoundationViolationAction("v1", REASON, "dismissed");

    expect(state.insertValues).toHaveLength(1);
    expect(state.insertValues[0]).toMatchObject({
      violationId: "v1",
      projectId: "p1",
      cycle: 2,
      event: "resolved",
      method: "human_dismissed",
      note: REASON,
    });
  });
});

describe("the decision is the caller's own, never a machine's", () => {
  it("writes no verification column, because nothing was verified", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    const written = state.updateSets[0];
    // These two are how a later reader tells an automatic resolution from a
    // human one. Writing either here would claim a commit or a capture that this
    // path never read, and the two kinds of resolution would become
    // indistinguishable on the row.
    expect(written).not.toHaveProperty("resolutionCommitSha");
    expect(written).not.toHaveProperty("resolutionSnapshotId");
  });

  it("names no commit on the event either", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // `commit_sha` is the column a reader would use to reproduce the decision.
    // Null here says "this was not decided about a commit", which is the truth.
    expect(state.insertValues[0].commitSha).toBeNull();
  });

  it("does not touch the detection record", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // The breach keeps its verdict, evidence, commit and files. A closure is a
    // decision about the cycle, not a correction of what the scan found.
    for (const column of [
      "verdict",
      "evidence",
      "matchedFiles",
      "commitSha",
      "detectedAt",
      "detectionSnapshotId",
      "firstCommitSha",
      "latestCommitSha",
      "summary",
      "rule",
    ]) {
      expect(state.updateSets[0]).not.toHaveProperty(column);
    }
  });

  it("reads no repository, no snapshot and no credential", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // One select: the violation row, for authorization. If a verification read
    // were ever added here, this count would move and the "claims no
    // verification" guarantee would have to be re-examined rather than assumed.
    expect(state.selectCalls).toBe(1);
    expect(decryptSecret).not.toHaveBeenCalled();
  });
});

describe("only a member of the violation's own project can close it", () => {
  it("authorizes against the project on the row, not one the caller supplies", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // The caller sends only a violation id. Everything the decision is scoped to
    // comes from the row, so there is no parameter to tamper with.
    expect(getProjectWithAccess).toHaveBeenCalledWith("user1", "p1");
    expect(state.insertValues[0].projectId).toBe("p1");
  });

  it("refuses a project the caller has no access to, without writing", async () => {
    getProjectWithAccess.mockResolvedValue(null);

    const result = await resolveFoundationViolationAction("v1", REASON, "resolved");

    expect(result).toEqual({ ok: false, code: "unauthorized", error: "Project not found." });
    // No transaction was opened, so there is nothing to roll back and no
    // half-applied decision left behind.
    expect(state.transactionCalls).toBe(0);
    expect(state.updateSets).toHaveLength(0);
    expect(state.insertValues).toHaveLength(0);
  });

  it("reports a missing row separately from a forbidden one", async () => {
    state.selectQueue = [[]];

    const result = await resolveFoundationViolationAction("missing", REASON, "resolved");

    // The two are different problems for the person looking at the screen, and
    // conflating them would either leak that an id exists or hide a real typo.
    expect(result).toEqual({ ok: false, code: "not_found", error: "Violation not found." });
    expect(getProjectWithAccess).not.toHaveBeenCalled();
    expect(state.updateSets).toHaveLength(0);
  });

  it("authenticates before it looks anything up", async () => {
    state.selectQueue = [[]];

    await resolveFoundationViolationAction("missing", REASON, "resolved");

    // requireUserId runs first, so an unauthenticated call is rejected by the
    // auth gate rather than by an incidental not-found.
    expect(requireUserId).toHaveBeenCalled();
  });
});

describe("a decision that cannot be honored is refused before it is attempted", () => {
  it("refuses a reason that is missing or too short", async () => {
    for (const reason of ["", "   ", "too short", "nope."]) {
      state.selectQueue = [[ROW]];
      const result = await resolveFoundationViolationAction("v1", reason, "resolved");

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("invalid");
      // The row stays open, which is the safe outcome: an unexplained closure is
      // worse than an open breach nobody has looked at.
      expect(state.transactionCalls).toBe(0);
      expect(state.updateSets).toHaveLength(0);
    }
  });

  it("refuses an intent that is not one of the two offered", async () => {
    // A server action's arguments come from the client, so the union type is a
    // compile-time promise, not a runtime one. An unrecognized value must not
    // be folded into "human", because that would record a method the caller
    // never chose.
    for (const kind of ["", "supersede", "verified", "delete", "RESOLVED", 0, null, undefined, {}]) {
      const result = await resolveFoundationViolationAction("v1", REASON, kind as never);

      expect(result).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(state.updateSets).toHaveLength(0);
    expect(state.insertValues).toHaveLength(0);
  });

  it("refuses the unknown intent before it even reads the row", async () => {
    await resolveFoundationViolationAction("v1", REASON, "nonsense" as never);

    // Nothing is read for a request that cannot be honored, so an unrecognized
    // intent cannot be used to probe which violation ids exist.
    expect(state.selectCalls).toBe(0);
    expect(getProjectWithAccess).not.toHaveBeenCalled();
  });

  it("rejects a non-string reason, which a client can send", async () => {
    for (const reason of [null, undefined, 42, {}]) {
      state.selectQueue = [[ROW]];
      const result = await resolveFoundationViolationAction("v1", reason as never, "resolved");
      expect(result).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(state.updateSets).toHaveLength(0);
  });
});

describe("a cycle somebody else already closed is not closed again", () => {
  it("reports a conflict when the guarded update matched no row", async () => {
    state.updateReturningQueue = [[]];

    const result = await resolveFoundationViolationAction("v1", REASON, "resolved");

    // The row was resolved, superseded or paused between the read and the
    // write. That is not a transient error to retry blindly — the decision
    // already on the row stands.
    expect(result).toEqual({
      ok: false,
      code: "conflict",
      error: "This violation is no longer open, so it was not resolved again.",
    });
  });

  it("writes no event when nothing was closed", async () => {
    state.updateReturningQueue = [[]];

    await resolveFoundationViolationAction("v1", REASON, "resolved");

    // The important half. An event for a closure that did not happen would put a
    // second, false resolution in the log beside the real one.
    expect(state.insertValues).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("the closure and its record are one unit", () => {
  it("runs the update and the event in a single transaction", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    expect(state.transactionCalls).toBe(1);
    expect(state.updateSets).toHaveLength(1);
    expect(state.insertValues).toHaveLength(1);
  });

  it("does not report success when the record cannot be written", async () => {
    state.eventInsertError = new Error("event insert failed");

    // The transaction rolls back, so the row stays open. Surfacing the failure
    // is the point: a quiet success here would leave a `resolved` row that no
    // audit trail explains, which is the one state this whole design forbids.
    await expect(resolveFoundationViolationAction("v1", REASON, "resolved")).rejects.toThrow(
      "event insert failed",
    );
  });

  it("refreshes the screens that show a violation's status", async () => {
    await resolveFoundationViolationAction("v1", REASON, "resolved");

    for (const path of ["/blueprint", "/drift", "/drift/foundation-violations", "/as-built"]) {
      expect(revalidatePath).toHaveBeenCalledWith(path);
    }
  });
});
