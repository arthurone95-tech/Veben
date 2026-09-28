import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateFoundationRules, scanFoundationSafely } from "@/lib/engine/foundation";

const { dbMock, selectQueue } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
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
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(() => selectQueue.shift() ?? []),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => qchain()) })),
    })),
  };
  return { dbMock, selectQueue };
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
vi.mock("@/lib/ai/foundation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/foundation")>();
  return {
    ...actual,
    resolveFoundationNvidiaConfig: vi.fn(() => ({
      provider: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "meta/llama-3.3-70b-instruct",
      apiKey: "test-key",
    })),
    isFoundationNvidiaConfigured: vi.fn(() => true),
    requestFoundationVerdict: vi.fn(),
  };
});

import { sendSystemAlertEmail } from "@/lib/email/templates";
import { getUserEmailById } from "@/lib/supabase/admin";
import { requestFoundationVerdict } from "@/lib/ai/foundation";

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
    });
    const [result] = await evaluateFoundationRules("p1", COMMITS, { ai: true });
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("ai");
    expect(result.summary).toBe("The shim depends on the network.");
    expect(requestFoundationVerdict).toHaveBeenCalledTimes(1);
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
    selectQueue.push([]); // open violation check for DOCX -> none
    selectQueue.push([{ id: "v2" }]); // DOCX insert returning -> new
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
    selectQueue.push([{ id: "v1" }]); // insert returning -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]); // project
    selectQueue.push([{ ownerId: "u1" }]); // workspace

    const result = await scanFoundationSafely("p1", COMMITS);

    expect(result).toEqual({ ok: true, violations: 1 });
    expect(dbMock.insert).toHaveBeenCalledTimes(1);
    expect(getUserEmailById).toHaveBeenCalledWith("u1");
    expect(sendSystemAlertEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner@example.com",
        title: "Foundation rule violated",
        actionUrl: "https://veben.app/drift?project=p1",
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
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(requestFoundationVerdict).mockResolvedValueOnce({
      verdict: "violated",
      summary: "The login flow calls a remote API.",
    });

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
    const valuesSpy = dbMock.insert.mock.results[0].value.values;
    expect(valuesSpy.mock.calls[0][0]).toMatchObject({
      foundationId: "r3",
      method: "ai",
      summary: "The login flow calls a remote API.",
      verdict: "violated",
    });
  });

  it("stays silent when the owner email is unavailable", async () => {
    selectQueue.push([DOCX_RULE]);
    selectQueue.push([]); // open check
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
    selectQueue.push([{ id: "v1" }]); // insert -> new
    selectQueue.push([{ workspaceId: "ws1", name: "Veben" }]);
    selectQueue.push([{ ownerId: "u1" }]);
    vi.mocked(sendSystemAlertEmail).mockRejectedValueOnce(new Error("resend down"));

    const result = await scanFoundationSafely("p1", COMMITS);
    expect(result).toEqual({ ok: true, violations: 1 });
  });
});
describe("scanFoundationSafely - evidence is a record, not a cache (Group A step 5)", () => {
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
    });

    const [result] = await evaluateFoundationRules("p1", COMMITS);

    expect(requestFoundationVerdict).toHaveBeenCalledTimes(1);
    expect(result.verdict).toBe("violated");
  });
});