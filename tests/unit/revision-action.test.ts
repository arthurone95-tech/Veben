import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { suggestRevisionAction } from "@/lib/actions/revisions";

const { requireUserId, getProjectWithAccess, getLatestBlueprint, getDriftAction, requestRevisionSuggestion } =
  vi.hoisted(() => ({
    requireUserId: vi.fn().mockResolvedValue("user1"),
    getProjectWithAccess: vi.fn().mockResolvedValue({ project: { id: "p1" }, workspaceId: "ws1" }),
    getLatestBlueprint: vi.fn().mockResolvedValue({ id: "bp1", version: 2, content: "True North", isLocked: true }),
    getDriftAction: vi.fn().mockResolvedValue({ commits: [{ message: "feat: x" }, { message: "fix: y" }] }),
    requestRevisionSuggestion: vi.fn().mockResolvedValue({ content: "New north", reason: "Pivot" }),
  }));

vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("@/lib/db/blueprint-utils", () => ({ getLatestBlueprint }));
vi.mock("@/lib/actions/sync", () => ({ getDriftAction }));
vi.mock("@/lib/ai/revisions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/revisions")>();
  return { ...actual, requestRevisionSuggestion };
});

const KEY = "NVIDIA_REVISION_API_KEY";
const MODEL = "NVIDIA_REVISION_MODEL";
const BASE = "NVIDIA_REVISION_BASE_URL";

describe("suggestRevisionAction (NVIDIA, gated)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env[KEY] = "nvk-test-key";
  });

  afterEach(() => {
    delete process.env[KEY];
    delete process.env[MODEL];
    delete process.env[BASE];
  });

  it("returns unauthorized without project access", async () => {
    getProjectWithAccess.mockResolvedValueOnce(null);
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result).toEqual({ ok: false, code: "unauthorized", error: "Project not found." });
    expect(requestRevisionSuggestion).not.toHaveBeenCalled();
  });

  it("returns no_blueprint when no Blueprint exists", async () => {
    getLatestBlueprint.mockResolvedValueOnce(null);
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result).toEqual({ ok: false, code: "no_blueprint", error: "Lock a Blueprint first." });
    expect(requestRevisionSuggestion).not.toHaveBeenCalled();
  });

  it("returns a clean unavailable state when the NVIDIA key is missing", async () => {
    delete process.env[KEY];
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result).toEqual({ ok: false, code: "not_configured", error: "Revision suggestions are unavailable right now." });
    expect(requestRevisionSuggestion).not.toHaveBeenCalled();
  });

  it("passes environment-derived provider config to the engine and returns the suggestion", async () => {
    process.env[MODEL] = "custom/model";
    process.env[BASE] = "https://proxy.example/v1";
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.suggestion).toEqual({ content: "New north", reason: "Pivot" });
    }
    expect(requestRevisionSuggestion).toHaveBeenCalledWith({
      apiKey: "nvk-test-key",
      baseUrl: "https://proxy.example/v1",
      model: "custom/model",
      blueprint: "True North",
      commitMessages: ["feat: x", "fix: y"],
    });
  });

  it("uses defaults for base URL and model when unset", async () => {
    await suggestRevisionAction({ projectId: "p1" });
    const call = requestRevisionSuggestion.mock.calls[0][0] as Record<string, string>;
    expect(call.baseUrl).toBe("https://integrate.api.nvidia.com/v1");
    // Pinned deliberately: the default has to be a model that answers inside the
    // 12s provider ceiling, and this assertion is what notices if it drifts back
    // to one that does not (docs/14).
    expect(call.model).toBe("nvidia/nemotron-3-super-120b-a12b");
  });

  it("maps provider failure to the friendly unavailable state without leaking details", async () => {
    requestRevisionSuggestion.mockRejectedValueOnce(new (await import("@/lib/ai/revisions")).RevisionUnavailableError("nvidia_http_401"));
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result).toEqual({ ok: false, code: "unavailable", error: "Revision suggestions are unavailable right now." });
  });

  it("maps unexpected provider failure to unavailable as well", async () => {
    requestRevisionSuggestion.mockRejectedValueOnce(new Error("boom: super secret details"));
    const result = await suggestRevisionAction({ projectId: "p1" });
    expect(result).toEqual({ ok: false, code: "unavailable", error: "Revision suggestions are unavailable right now." });
    expect(JSON.stringify(result)).not.toContain("boom");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});