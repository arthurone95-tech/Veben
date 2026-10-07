import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateFoundationRules, scanFoundationSafely } from "@/lib/engine/foundation";

const { dbMock, selectQueue, conflictCalls, eventInserts } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const conflictCalls: unknown[] = [];
  const eventInserts: unknown[] = [];
  const qchain = () => {
    const q: {
      where: () => ReturnType<typeof qchain>;
      orderBy: () => ReturnType<typeof qchain>;
      limit: () => ReturnType<typeof qchain>;
      then: (resolve: (v: unknown) => void) => void;
    } = {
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
      values: vi.fn((values: unknown) => ({
        onConflictDoNothing: vi.fn((config: unknown) => {
          conflictCalls.push(config);
          return { returning: vi.fn(() => selectQueue.shift() ?? []) };
        }),
        // Step 13: the `detected` and `reopened` events are plain inserts with
        // no conflict clause, recorded so a test can assert what was announced.
        then: (resolve: (v: unknown) => void) => {
          eventInserts.push(values);
          resolve([]);
        },
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => qchain()) })),
    })),
    // Step 13 wraps the insert and its lifecycle events in one transaction, so
    // a partial write cannot leave a breach recorded without a detection event.
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(dbMock)),
  };
  return { dbMock, selectQueue, conflictCalls, eventInserts };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  foundations: {},
  // The engine builds its conflict target from the real column reference, so the
  // mock has to expose one; otherwise `target` is `undefined` and the assertion
  // below would pass for the wrong reason.
  foundationViolations: { id: "id", foundationId: "foundation_id" },
  // The lifecycle events are announced on the row they belong to, so the engine
  // needs the real project column to fill them.
  foundationViolationEvents: {},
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
vi.mock("@/lib/ai/foundation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/foundation")>();
  return {
    ...actual,
    resolveFoundationNvidiaConfig: vi.fn(() => ({
      provider: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "nvidia/nemotron-3-super-120b-a12b",
      apiKey: "test-key",
    })),
    isFoundationNvidiaConfigured: vi.fn(() => true),
    requestFoundationVerdict: vi.fn(),
  };
});

import { sendSystemAlertEmail } from "@/lib/email/templates";
import { getUserEmailById } from "@/lib/supabase/admin";
import { requestFoundationVerdict, FoundationUnavailableError } from "@/lib/ai/foundation";

const SECRET_RULE = {
  id: "r1",
  projectId: "p1",
  rule: "never commit api keys",
  isActive: true,
  createdAt: new Date(),
};

const DOCX_RULE = {
  id: "r2",
  projectId: "p1",
  rule: "the project must use TypeScript only",
  isActive: true,
  createdAt: new Date(),
};

const SEMANTIC_RULE = {
  id: "r3",
  projectId: "p1",
  rule: "the mobile app must work without an internet connection",
  isActive: true,
  createdAt: new Date(),
};

const COMMITS = [{ sha: "abc123", message: "chore: something", changedFiles: ["docs/report.docx"] }];

describe("evaluateFoundationRules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("does nothing without commits", async () => {
    const result = await evaluateFoundationRules("p1", []);
    expect(result).toEqual([]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("does nothing without active rules", async () => {
    selectQueue.push([]);
    const result = await evaluateFoundationRules("p1", COMMITS);
    expect(result).toEqual([]);
  });

  it("resolves a deterministic violation for a .docx under a TypeScript-only rule", async () => {
    selectQueue.push([DOCX_RULE]);
    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: false });
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.foundationId).toBe("r2");
    expect(result.evidence.matchedFiles).toEqual(["docs/report.docx"]);
  });

  it("stays at insufficient when the rule maps to no deterministic vocabulary", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: false });
    expect(result.verdict).toBe("insufficient");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.evaluator).toBe("none");
  });

  it("never calls the model for rules the determinist already decided", async () => {
    selectQueue.push([SECRET_RULE]);
    // The rule maps to the secret evaluator; the example file is a template so
    // it resolves deterministically without the model.
    await evaluateFoundationRules(
      "p1",
      [{ sha: "x", message: "chore: tidy", changedFiles: ["config/api-keys.example.json"] }],
      { ai: true },
    );
    expect(requestFoundationVerdict).not.toHaveBeenCalled();
  });

  it("decides a diff-backed secret breach deterministically and never calls the model", async () => {
    selectQueue.push([SECRET_RULE]);
    const [result] = await evaluateFoundationRules(
      "p1",
      [
        {
          sha: "78e759f",
          message: "we test",
          changedFiles: ["test-secret.txt"],
          changedFileDiffs: { "test-secret.txt": "+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET" },
        },
      ],
      { ai: true },
    );
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual(["test-secret.txt"]);
    expect(requestFoundationVerdict).not.toHaveBeenCalled();
  });

  it("keeps semantic rules insufficient when only diff evidence is available", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    const [result] = await evaluateFoundationRules(
      "p1",
      [
        {
          sha: "a1b2c3",
          message: "feat: sync",
          changedFiles: ["src/sync/client.ts"],
          changedFileDiffs: { "src/sync/client.ts": "+const SESSION_KEY = \"x\";" },
        },
      ],
      { ai: false },
    );
    expect(result.verdict).toBe("insufficient");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("lets the model refine an insufficient result and tags it as AI", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The shim depends on the network.",
      commitSha: "abc123",
    });
    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("ai");
    expect(result.summary).toBe("The shim depends on the network.");
    expect(requestFoundationVerdict).toHaveBeenCalledTimes(1);
  });

  it("anchors an AI violation to the commit it was shown (Group A.1)", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The shim depends on the network.",
      commitSha: "abc123",
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });

    // Before this fix the row was stored with `commitSha: ""` and
    // `matchedFiles: null`, so no later pass could ever attribute the breach.
    expect(result.evidence.commitSha).toBe("abc123");
    expect(result.evidence.matchedFiles).toEqual(["docs/report.docx"]);
    expect(result.evidence.commits.map((c) => c.sha)).toEqual(["abc123"]);
  });

  it("derives the commit anchor from a file the model named", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "docs/report.docx was added with a forbidden extension.",
      matchedFiles: ["docs/report.docx"],
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });

    expect(result.verdict).toBe("violated");
    expect(result.evidence.commitSha).toBe("abc123");
    expect(result.evidence.matchedFiles).toEqual(["docs/report.docx"]);
  });

  it("keeps a satisfied AI verdict free of motivating evidence", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "satisfied",
      summary: "Nothing in the window contradicts the rule.",
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });

    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.commits).toEqual([]);
    expect(result.evidence.matchedFiles).toEqual([]);
    expect(result.evidence.commitSha).toBe("");
  });

  it("keeps insufficient when the model is also unsure or unavailable", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockRejectedValueOnce(new Error("unreachable"));
    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });
    expect(result.verdict).toBe("insufficient");
    expect(result.method).toBe("deterministic");
  });
});

describe("scanFoundationSafely", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("surfaces an evaluation failure as a distinct non-blocking error", async () => {
    dbMock.select.mockImplementationOnce(() => {
      throw new Error("db down");
    });
    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result.ok).toBe(false);
    expect(result.violations).toBe(0);
    expect(result.error).toEqual({ phase: "evaluate", message: "db down" });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("surfaces a persistence failure without claiming a clean scan", async () => {
    selectQueue.push([DOCX_RULE]); // foundations
    selectQueue.push([]); // open violation check -> none
    dbMock.insert.mockImplementationOnce(() => {
      throw new Error("insert failed");
    });

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result.ok).toBe(false);
    expect(result.violations).toBe(0);
    expect(result.error).toEqual({ phase: "persist", message: "insert failed" });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("persist failures never block later rules from persisting", async () => {
    const EXT_RULE = { ...DOCX_RULE, id: "r2", rule: "never allow .docx or .pdf files" };
    selectQueue.push([EXT_RULE, DOCX_RULE]); // foundations (order: EXT first)
    selectQueue.push([]); // open violation check for EXT -> none
    // The cycle lookup now runs inside the transaction, before the insert, so
    // it consumes a queue entry even though the insert is about to throw.
    selectQueue.push([]); // cycle lookup for EXT
    selectQueue.push([]); // open violation check for DOCX -> none
    selectQueue.push([]); // cycle lookup for DOCX
    selectQueue.push([{ id: "v2" }]); // DOCX insert returning -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]); // project
    selectQueue.push([{ ownerId: "u1" }]); // workspace
    dbMock.insert.mockImplementationOnce(() => {
      throw new Error("first insert failed");
    });

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result.ok).toBe(false);
    expect(result.violations).toBe(1); // second rule still persisted
    expect(result.error).toEqual({ phase: "persist", message: "first insert failed" });
  });

  it("inserts a new violation and emails the owner exactly once", async () => {
    selectQueue.push([DOCX_RULE]); // foundations
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert returning -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]); // project
    selectQueue.push([{ ownerId: "u1" }]); // workspace

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 1 });
    // Two inserts, not one: the violation row and the `detected` event that
    // announces it, in one transaction (step 13). The email is still sent once,
    // because the owner is notified about the breach, not about the event.
    expect(dbMock.insert).toHaveBeenCalledTimes(2);
    expect(getUserEmailById).toHaveBeenCalledWith("u1");
    expect(sendSystemAlertEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner@example.com",
        title: "Foundation rule violated",
        actionUrl: "https://veben.app/projects/p1/drift/foundation-violations",
        summary: expect.stringContaining("1 new Foundation violation"),
      }),
    );
  });

  it("updates an existing open violation without duplicating rows or emailing", async () => {
    selectQueue.push([DOCX_RULE]); // foundations
    selectQueue.push([{ id: "v1" }]); // already open -> update

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).toHaveBeenCalledTimes(1);
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("closes an open violation to satisfied and sends no email", async () => {
    const satisfiedCommit = [{ sha: "abc123", message: "chore: tsx only here", changedFiles: ["src/app.tsx"] }];
    selectQueue.push([DOCX_RULE]); // foundations
    selectQueue.push([{ id: "v1" }]); // open violation -> close

    const result = await scanFoundationSafely("p1", satisfiedCommit);

    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.update).toHaveBeenCalledTimes(1);
    const setSpy = dbMock.update.mock.results[0].value.set;
    expect(setSpy.mock.calls[0][0]).toMatchObject({ status: "satisfied", verdict: "satisfied" });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("persists nothing for an insufficient verdict", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations only
    // Stated rather than left to an unconfigured mock. These two tests used to
    // pass because the mocked model returned nothing at all and a blanket catch
    // turned that into the deterministic answer - so they asserted the right
    // outcome for the wrong reason, and could not tell a considered "no opinion"
    // from a model that was never actually asked.
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "insufficient",
      summary: "The commits say nothing about connectivity.",
    });
    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("persists a diff-backed violation with safe evidence only (no raw credential)", async () => {
    selectQueue.push([SECRET_RULE]); // foundations
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([{ id: "v1" }]); // insert returning -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]); // project
    selectQueue.push([{ ownerId: "u1" }]); // workspace

    const result = await scanFoundationSafely("p1", [
      {
        sha: "78e759f",
        message: "we test",
        changedFiles: ["test-secret.txt"],
        changedFileDiffs: { "test-secret.txt": "+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET" },
      },
    ]);

    expect(result).toEqual({ ok: true, violations: 1 });
    expect(requestFoundationVerdict).not.toHaveBeenCalled();
    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    const inserted = valuesSpy.mock.calls[0][0];
    expect(inserted).toMatchObject({
      foundationId: "r1",
      commitSha: "78e759f",
      method: "deterministic",
      verdict: "violated",
    });
    expect(inserted.matchedFiles).toEqual(["test-secret.txt"]);
    const serialized = JSON.stringify(inserted);
    expect(serialized).not.toContain("TEST_ONLY_NOT_A_REAL_SECRET");
    expect(serialized).not.toContain("API_KEY=");
  });

  it("persists nothing for an insufficient verdict even when a diff is present", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations only
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "insufficient",
      summary: "The diff shows a cache, not an offline capability.",
    });
    const result = await scanFoundationSafely("p1", [
      {
        sha: "b2c3d4",
        message: "feat: offline cache",
        changedFiles: ["src/cache/store.ts"],
        changedFileDiffs: { "src/cache/store.ts": "+const CACHE_VERSION = 2;" },
      },
    ]);
    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("lets the AI verdict drive persistence when the model resolves a violation", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations
    selectQueue.push([]); // open violation check
    selectQueue.push([]); // cycle lookup: no earlier cycle -> cycle 1
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The login flow calls a remote API.",
      commitSha: "abc123",
    });

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy.mock.calls[0][0]).toMatchObject({
      foundationId: "r3",
      method: "ai",
      summary: "The login flow calls a remote API.",
      verdict: "violated",
      commitSha: "abc123",
      matchedFiles: ["docs/report.docx"],
    });
  });

  it("stays silent when the owner email is unavailable", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([]); // open check
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(getUserEmailById).mockResolvedValueOnce(null);

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });

  it("never lets an email failure affect the scan result", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([]); // open check
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(sendSystemAlertEmail).mockRejectedValueOnce(new Error("resend down"));

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
  });
});
describe("scanFoundationSafely - evidence is a record, not a cache (Group A step 5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("keeps the original commit when the same rule breaches again", async () => {
    selectQueue.push([DOCX_RULE]); // foundations
    selectQueue.push([
      {
        id: "v1",
        evidence: {
          evaluator: "extension_denylist",
          summary: "docs/report.docx was added with a forbidden extension.",
          commits: [{ sha: "first", message: "chore: add report", changedFiles: ["docs/report.docx"] }],
          matchedFiles: ["docs/report.docx"],
          commitSha: "first",
        },
        matchedFiles: ["docs/report.docx"],
        snapshotId: "snap1",
      },
    ]);

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 0 });
    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    // The row must keep naming the commit that opened it.
    expect(setValues).not.toHaveProperty("commitSha");
    expect(setValues.evidence.commitSha).toBe("first");
    expect(setValues.evidence.summary).toBe("docs/report.docx was added with a forbidden extension.");
  });

  it("widens matched files and the commit list on a repeat breach", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([
      {
        id: "v1",
        evidence: {
          evaluator: "extension_denylist",
          summary: "first breach",
          commits: [{ sha: "first", message: "chore: one", changedFiles: ["a.docx"] }],
          matchedFiles: ["a.docx"],
          commitSha: "first",
        },
        matchedFiles: ["a.docx"],
        snapshotId: "snap1",
      },
    ]);

    await scanFoundationSafely("p1", [
      {
        sha: "second",
        message: "chore: two",
        changedFiles: ["b.docx"],
        changedFileInfo: [
          { filename: "b.docx", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
    ]);

    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    expect(setValues.matchedFiles).toEqual(["a.docx", "b.docx"]);
    expect(setValues.evidence.matchedFiles).toEqual(["a.docx", "b.docx"]);
    expect(setValues.evidence.commits.map((c: { sha: string }) => c.sha)).toEqual(["first", "second"]);
    expect(setValues.evidence.commitSha).toBe("first");
  });

  it("does not blank commit_sha or rewrite evidence when a violation is closed", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([{ id: "v1" }]);

    await scanFoundationSafely("p1", [
      { sha: "clean", message: "chore: tsx only here", changedFiles: ["src/app.tsx"] },
    ]);

    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    // This is where the detection record used to be overwritten with an empty
    // commit sha and a fresh, empty evidence object.
    expect(setValues).not.toHaveProperty("commitSha");
    expect(setValues).not.toHaveProperty("evidence");
    expect(setValues).not.toHaveProperty("matchedFiles");
    expect(setValues).toEqual({
      status: "satisfied",
      verdict: "satisfied",
      updatedAt: expect.any(Date),
    });
  });
});

describe("scanFoundationSafely - the insert names its conflict target (Group A.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("targets the one-open-per-rule partial index explicitly", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    await scanFoundationSafely("p1", COMMITS);

    expect(conflictCalls).toHaveLength(1);
    const config = conflictCalls[0] as { target?: unknown; where?: unknown };
    // A target-less `onConflictDoNothing()` swallows every conflict, so a
    // foreign-key failure returned zero rows and the rule was reported as
    // cleanly not-violated (docs/14 #67).
    expect(config.target).toBeDefined();
    expect(config.where).toBeDefined();
  });

  it("reports an invariant race as already open instead of a lost write", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup
    selectQueue.push([]); // insert returned nothing: the index already had a row
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]); // project
    selectQueue.push([{ ownerId: "u1" }]); // workspace

    const result = await scanFoundationSafely("p1", COMMITS);

    // No new violation, no crash, and no claim of a clean scan.
    expect(result).toEqual({ ok: true, violations: 0 });
    expect(result.error).toBeUndefined();
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });
});

describe("scanFoundationSafely - a scan that could not run says so (Group A step 6)", () => {
  it("reports an incomplete evaluation instead of a clean result for an empty window", async () => {
    const result = await scanFoundationSafely("p1", []);

    expect(result.ok).toBe(false);
    expect(result.violations).toBe(0);
    expect(result.error?.phase).toBe("evaluate");
    expect(result.error?.message).toMatch(/no commits/);
    expect(dbMock.select).not.toHaveBeenCalled();
  });
});
describe("evidence gaps are not sent to the model (Group A step 4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("leaves a rule insufficient instead of asking NVIDIA to guess about unexamined files", async () => {
    selectQueue.push([DOCX_RULE]); // foundations

    const [result] = await evaluateFoundationRules("p1", [
      {
        sha: "unread",
        message: "chore: something",
        changedFiles: [], // never fetched, so nothing is actually known
        fileEvidenceFetched: false,
      },
    ]);

    expect(result.verdict).toBe("insufficient");
    expect(requestFoundationVerdict).not.toHaveBeenCalled();
    expect(result.evidence.unexaminedCommits).toEqual(["unread"]);
    expect(result.summary).toMatch(/not examined at file level/);
  });

  it("still consults the model for a genuine ambiguity it can reason about", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The login flow calls a remote API.",
      commitSha: "abc123",
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS);

    expect(requestFoundationVerdict).toHaveBeenCalledTimes(1);
    expect(result.verdict).toBe("violated");
  });

  it("refuses an AI violation that names no commit or file it was shown", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "Something is wrong somewhere.",
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS);

    // An unattributable verdict is a false-clean claim, so it is reported as
    // an undecided rule rather than stored.
    expect(result.verdict).toBe("insufficient");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.commitSha).toBe("");
  });

  it("refuses an AI violation that names a commit or file it was never given", async () => {
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "Commit deadbeef breaches the rule.",
      commitSha: "deadbeef",
      matchedFiles: ["src/not-in-the-window.ts"],
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS);

    expect(result.verdict).toBe("insufficient");
    expect(result.method).toBe("deterministic");
  });

  it("persists nothing when the model cannot attribute its own violation", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "Something is wrong somewhere.",
    });

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
    expect(sendSystemAlertEmail).not.toHaveBeenCalled();
  });
});
/**
 * The detection anchor reaches the database (docs/14 entry 80.3).
 *
 * `first_commit_sha` was added by migration 0009 and backfilled for the rows
 * that already existed, so every row had an anchor and the column read as
 * healthy. Nothing in the insert path ever set it, so each *new* violation would
 * have carried a null anchor and the resolution pass's ancestry floor would
 * refuse it forever. These tests assert the writer, because the backfill is what
 * hid its absence.
 */
describe("scanFoundationSafely persists the detection anchor", () => {
  const EXE_RULE = {
    id: "r9",
    projectId: "p1",
    rule: "Do not commit any .exe or .bin files.",
    isActive: true,
    createdAt: new Date(),
  };

  const addedCommit = (sha: string, path: string) => ({
    sha,
    message: `chore: add ${path}`,
    changedFiles: [path],
    changedFileInfo: [
      { filename: path, status: "added" as const, type: "file" as const, previousFilename: null },
    ],
    fileEvidenceFetched: true,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
  });

  it("writes the commit that introduced the offending path", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup: no earlier cycle -> cycle 1
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    await scanFoundationSafely("p1", [
      addedCommit("newest", "my-test/dist/Atool.exe"),
      addedCommit("introduced", "my-test/dist/Atool.exe"),
    ]);

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    const inserted = valuesSpy.mock.calls[0][0];
    // The introducing commit, not the trigger commit the row also records.
    expect(inserted.firstCommitSha).toBe("introduced");
    expect(inserted.commitSha).toBe("newest");
  });

  it("writes null rather than a guess when the anchor cannot be established", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]);
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]);
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    // No per-file status, so nothing distinguishes "added" from "modified".
    await scanFoundationSafely("p1", [
      { sha: "no-status", message: "chore: add", changedFiles: ["my-test/dist/Atool.exe"] },
    ]);

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    // Explicitly null, not absent: the column exists, the proof does not.
    expect(valuesSpy.mock.calls[0][0]).toHaveProperty("firstCommitSha", null);
  });

  it("never moves the anchor when the same rule breaches again", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([
      {
        id: "v1",
        evidence: {
          evaluator: "extension_denylist",
          summary: "first breach",
          commits: [{ sha: "introduced", message: "chore: add", changedFiles: ["my-test/dist/Atool.exe"] }],
          matchedFiles: ["my-test/dist/Atool.exe"],
          commitSha: "introduced",
          firstBreachCommitSha: "introduced",
        },
        matchedFiles: ["my-test/dist/Atool.exe"],
        snapshotId: "snap1",
      },
    ]);

    await scanFoundationSafely("p1", [addedCommit("later", "my-test/dist/Btool.exe")], "snap2");

    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    // The detection anchor is written once and never rewritten (docs/20 section 11.2).
    // A later, better-evidenced scan must not silently re-anchor a cycle: the
    // recorded proof would stop describing the breach it was recorded for.
    expect(setValues).not.toHaveProperty("firstCommitSha");
    // And the stored evidence keeps naming the commit the row was opened with,
    // so the JSON and the column cannot end up describing two different anchors.
    expect(setValues.evidence.firstBreachCommitSha).toBe("introduced");
  });
});

/**
 * One row is one breach cycle, counted per rule from 1.
 *
 * `cycle` was declared with `default(1)` and read by the resolution pass, which
 * reports it on every shadow record, but nothing ever wrote it. Every row
 * therefore claimed to be cycle 1, so a rule that breached, was fixed, and
 * breached again produced two rows both numbered 1 - and the lifecycle trail
 * (migration 0010) keys on that number. The previous cycle's row is never
 * rewritten, which is correct, so the *only* way a reopen can be distinguished
 * from the first breach is the number this write puts on the new row.
 */
describe("scanFoundationSafely numbers breach cycles per rule", () => {
  const EXE_RULE = {
    id: "r9",
    projectId: "p1",
    rule: "Do not commit any .exe or .bin files.",
    isActive: true,
    createdAt: new Date(),
  };

  const addedCommit = (sha: string, path: string) => ({
    sha,
    message: `chore: add ${path}`,
    changedFiles: [path],
    changedFileInfo: [
      { filename: path, status: "added" as const, type: "file" as const, previousFilename: null },
    ],
    fileEvidenceFetched: true,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    // Step 13: lifecycle events accumulate in an array, and clearing the mocks
    // does not clear an array. Without this a test would see the previous
    // test's `detected` and `reopened` events as its own.
    eventInserts.length = 0;
  });

  it("records cycle 1 for a rule's first breach", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none
    selectQueue.push([]); // cycle lookup: no earlier cycle
    selectQueue.push([{ id: "v1" }]);

    await scanFoundationSafely("p1", [addedCommit("c1", "dist/a.exe")]);

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy.mock.calls[0][0].cycle).toBe(1);
  });

  it("records the next cycle when the rule breaches again after being closed", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none (the previous cycle is closed)
    // The highest existing cycle for this rule. Read, not counted, so a row that
    // predates this write cannot renumber itself.
    selectQueue.push([{ cycle: 1 }]);
    selectQueue.push([{ id: "v2" }]);

    await scanFoundationSafely("p1", [addedCommit("c2", "dist/b.exe")]);

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy.mock.calls[0][0].cycle).toBe(2);
  });

  it("gives the new cycle its own anchor and leaves the closed one alone", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none
    selectQueue.push([{ cycle: 1 }]);
    selectQueue.push([{ id: "v2" }]);

    await scanFoundationSafely("p1", [addedCommit("second-breach", "dist/b.exe")], "snap9");

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    const inserted = valuesSpy.mock.calls[0][0];
    // A new row, so a new anchor: the old cycle keeps describing its own breach
    // and the new one gets the commit that introduced this file.
    expect(inserted.cycle).toBe(2);
    expect(inserted.firstCommitSha).toBe("second-breach");
    expect(inserted.detectionSnapshotId).toBe("snap9");
    // Nothing rewrote the previous row: a reopen is a new row by design.
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("keeps the detection snapshot separate from the drifting latest scan", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]);
    selectQueue.push([]);
    selectQueue.push([{ id: "v1" }]);

    await scanFoundationSafely("p1", [addedCommit("c1", "dist/a.exe")], "snap-detect");

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    const inserted = valuesSpy.mock.calls[0][0];
    // Both start out equal, which is the point: `detectionSnapshotId` stays put
    // for the life of the cycle while `snapshotId` follows later scans.
    expect(inserted.detectionSnapshotId).toBe("snap-detect");
    expect(inserted.snapshotId).toBe("snap-detect");
  });

  it("never rewrites the detection snapshot on a later scan", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([
      {
        id: "v1",
        evidence: {
          evaluator: "extension_denylist",
          summary: "first breach",
          commits: [{ sha: "c1", message: "chore: add", changedFiles: ["dist/a.exe"] }],
          matchedFiles: ["dist/a.exe"],
          commitSha: "c1",
          firstBreachCommitSha: "c1",
        },
        matchedFiles: ["dist/a.exe"],
        snapshotId: "snap-detect",
      },
    ]);

    await scanFoundationSafely("p1", [addedCommit("c2", "dist/b.exe")], "snap-later");

    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    // `snapshotId` follows the latest scan; the detection snapshot does not move.
    // Leaving `detectionSnapshotId` out of the update is what keeps it stable, and
    // it is the whole reason the column was split out from `snapshotId`.
    expect(setValues.snapshotId).toBe("snap-later");
    expect(setValues).not.toHaveProperty("detectionSnapshotId");
  });

  it("does not overwrite a stored detection anchor in the merged evidence", async () => {
    // The evidence JSON also carries a `firstBreachCommitSha`. On a repeat scan
    // the fresh evidence is merged in, and a fresh anchor from a later window
    // would contradict the column this row was opened with. `commitSha` is
    // already protected that way; the anchor needed the same treatment.
    selectQueue.push([EXE_RULE]);
    selectQueue.push([
      {
        id: "v1",
        evidence: {
          evaluator: "extension_denylist",
          summary: "first breach",
          commits: [{ sha: "c1", message: "chore: add", changedFiles: ["dist/a.exe"] }],
          matchedFiles: ["dist/a.exe"],
          commitSha: "c1",
          firstBreachCommitSha: "c1",
        },
        matchedFiles: ["dist/a.exe"],
        snapshotId: "snap-detect",
      },
    ]);

    await scanFoundationSafely("p1", [addedCommit("c2", "dist/b.exe")]);

    const setValues = dbMock.update.mock.results[0].value.set.mock.calls[0][0];
    expect(setValues.evidence.commitSha).toBe("c1");
    expect(setValues.evidence.firstBreachCommitSha).toBe("c1");
  });
});

/**
 * Step 13: a new cycle is announced, not just written.
 *
 * A violation row appearing is a fact the rest of the system can read, but it
 * says nothing about *when* the breach started or what came before it. The
 * lifecycle log is what makes the sequence reconstructible: this rule breached,
 * it was closed, it breached again. Without a `detected` event per cycle there
 * is no way to tell a first breach from a recurrence, and a `reopened` breach
 * is indistinguishable from a new one.
 *
 * Both are appended in the same transaction as the row, so a cycle that exists
 * always has its announcement, and an announcement can never describe a cycle
 * that was rolled back.
 */
describe("scanFoundationSafely announces every new cycle", () => {
  const EXE_RULE = {
    id: "r9",
    projectId: "p1",
    rule: "Do not commit any .exe or .bin files.",
    isActive: true,
    createdAt: new Date(),
  };

  const addedCommit = (sha: string, path: string) => ({
    sha,
    message: `chore: add ${path}`,
    changedFiles: [path],
    changedFileInfo: [
      { filename: path, status: "added" as const, type: "file" as const, previousFilename: null },
    ],
    fileEvidenceFetched: true,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
    eventInserts.length = 0;
  });

  it("records a detected event for a first breach", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none
    selectQueue.push([]); // cycle lookup: no earlier cycle
    selectQueue.push([{ id: "v1" }]);

    await scanFoundationSafely("p1", [addedCommit("c1", "dist/a.exe")]);

    expect(eventInserts).toHaveLength(1);
    expect(eventInserts[0]).toMatchObject({
      event: "detected",
      projectId: "p1",
      cycle: 1,
      // The commit the scan actually observed, so the event is reproducible.
      commitSha: "c1",
    });
  });

  it("records reopened as well as detected when a rule breaches again", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none (the last cycle is closed)
    selectQueue.push([{ cycle: 1 }]); // an earlier cycle exists
    selectQueue.push([{ id: "v2" }]);

    await scanFoundationSafely("p1", [addedCommit("c2", "dist/b.exe")]);

    // Reopened first, then detected: the cycle was declared open before it was
    // announced as a breach. Reading the log in order tells the whole story.
    expect(eventInserts.map((e) => (e as { event: string }).event)).toEqual(["reopened", "detected"]);
    expect(eventInserts[0]).toMatchObject({ event: "reopened", cycle: 2 });
    expect(eventInserts[1]).toMatchObject({ event: "detected", cycle: 2 });
  });

  it("does not claim the cycle was reopened when it is the first one", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]); // open check -> none
    selectQueue.push([]); // cycle lookup: no earlier cycle
    selectQueue.push([{ id: "v1" }]);

    await scanFoundationSafely("p1", [addedCommit("c1", "dist/a.exe")]);

    // A first breach is a detection, never a reopening. Writing `reopened` here
    // would imply a closure that never happened.
    expect(eventInserts.map((e) => (e as { event: string }).event)).not.toContain("reopened");
  });

  it("announces nothing when the breach was already open", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([{ id: "v1", evidence: { commits: [] }, matchedFiles: [] }]);

    await scanFoundationSafely("p1", [addedCommit("c1", "dist/a.exe")]);

    // A continuing breach updates the open row; it is not a new cycle and must
    // not be announced as one, or the log fills with detections that never
    // happened.
    expect(eventInserts).toHaveLength(0);
  });

  it("announces nothing when the breach is gone", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([{ id: "v1", evidence: { commits: [] }, matchedFiles: [] }]);

    await scanFoundationSafely("p1", []);

    // Closing an open violation to `satisfied` is a detection-path transition,
    // not one of the five lifecycle events, and it is deliberately not announced
    // here. Step 13 does not add a `satisfied` event.
    expect(eventInserts).toHaveLength(0);
  });

  it("writes the violation and its events inside one transaction", async () => {
    selectQueue.push([EXE_RULE]);
    selectQueue.push([]);
    selectQueue.push([{ cycle: 1 }]);
    selectQueue.push([{ id: "v2" }]);

    await scanFoundationSafely("p1", [addedCommit("c2", "dist/b.exe")]);

    // One transaction for the row and both events. An event that survived a
    // rolled-back insert would put a cycle in the log that does not exist.
    expect(dbMock.transaction).toHaveBeenCalledTimes(1);
  });
});

/**
 * An AI verdict cannot invent a detection anchor.
 *
 * The anchor is the commit the ancestry floor compares against, so a value
 * invented by a model would let a violation be resolved on the strength of a
 * commit nobody verified introduced anything. The model sees commit metadata
 * only - no per-file status - so on the AI path there is no evidence from which
 * an introducing commit could be derived, and the only safe answer is none.
 *
 * The consequence is deliberate: an AI-detected violation is `cannot_decide`
 * rather than resolvable. That is conservative in the right direction, and it is
 * a missing capability rather than a missing write.
 */
describe("scanFoundationSafely and the model's verdict", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    conflictCalls.length = 0;
  });

  it("persists a null anchor for a model-decided violation", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The login flow calls a remote API.",
      commitSha: "abc123",
      matchedFiles: ["src/auth.ts"],
    });

    await scanFoundationSafely("p1", COMMITS);

    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    const inserted = valuesSpy.mock.calls[0][0];
    expect(inserted.method).toBe("ai");
    // The commit the model named is recorded as the trigger commit...
    expect(inserted.commitSha).toBe("abc123");
    // ...and is *not* promoted to the detection anchor. A model naming a commit
    // is an attribution, not proof that the commit introduced the breach.
    expect(inserted.firstCommitSha).toBeNull();
  });

  it("refuses a model verdict that names nothing it was shown", async () => {
    selectQueue.push([SEMANTIC_RULE]); // foundations
    selectQueue.push([]); // open violation check

    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "Something is wrong somewhere.",
      commitSha: "not-a-real-commit",
    });

    const result = await scanFoundationSafely("p1", COMMITS);

    // Unattributable, so nothing is stored at all: not a violation, and not a
    // silent clean either.
    expect(result).toEqual({ ok: true, violations: 0 });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("accepts the abbreviated sha the prompt shows the model", async () => {
    // The regression this pins. The prompt abbreviates every sha to seven
    // characters; the engine used to demand an exact full-sha match, so a model
    // that copied the identifier it was given was rejected every time and the
    // commit anchor silently fell back to file attribution. The fixture below
    // uses real 40-character shas on purpose - at the six characters every other
    // fixture in this file used, abbreviating is a no-op and the bug is invisible.
    const real = [
      {
        sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        message: "feat: call the payments API from the browser bundle",
        changedFiles: ["src/checkout/pay.ts"],
      },
    ];

    selectQueue.push([SEMANTIC_RULE]); // foundations
    selectQueue.push([]); // open violation check -> none
    selectQueue.push([]); // cycle lookup
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);

    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "Payment processing runs in the client bundle.",
      // Exactly what the model can see in the prompt.
      commitSha: "a1b2c3d",
    });

    await scanFoundationSafely("p1", real);

    const inserted = dbMock.insert.mock.results[0].value.values.mock.calls[0][0];
    expect(inserted.method).toBe("ai");
    // Resolved back to the full sha rather than stored as an abbreviation that
    // matches nothing in the repository.
    expect(inserted.commitSha).toBe("a1b2c3d4e5f60718293a4b5c6d7e8f9012345678");
  });

  it("logs a provider failure with a code instead of swallowing it", async () => {
    // Every provider fault produces the same verdict - a plain `insufficient`.
    // Without this line an unreachable provider is indistinguishable from a model
    // that read the evidence and had no opinion, and Layer 2 can be dead for
    // weeks while every rule honestly reports "not enough signal".
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockRejectedValueOnce(
      new FoundationUnavailableError("nvidia_rate_limited"),
    );

    try {
      const result = await scanFoundationSafely("p1", COMMITS);
      // The verdict is unchanged: a model fault never becomes a violation.
      expect(result).toEqual({ ok: true, violations: 0 });
      expect(dbMock.insert).not.toHaveBeenCalled();

      const line = warn.mock.calls.map(([tag, body]) => `${tag} ${String(body)}`).join("\n");
      expect(line).toContain("[foundation:ai]");
      expect(line).toContain("provider_unavailable");
      expect(line).toContain("nvidia_rate_limited");
      // Identifiers and codes only. A rule's text and the repository's paths are
      // not in this line.
      expect(line).not.toContain(SEMANTIC_RULE.rule);
      expect(line).not.toContain("docs/report.docx");
    } finally {
      warn.mockRestore();
    }
  });

  it("logs a considered opinion as an answer rather than a fault", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    selectQueue.push([SEMANTIC_RULE]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "insufficient",
      summary: "The commits say nothing about connectivity.",
    });

    try {
      await scanFoundationSafely("p1", COMMITS);
      const line = warn.mock.calls.map(([tag, body]) => `${tag} ${String(body)}`).join("\n");
      expect(line).toContain("model_insufficient");
      expect(line).not.toContain("provider_unavailable");
    } finally {
      warn.mockRestore();
    }
  });
});
