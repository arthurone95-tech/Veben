import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncProjectAction } from "@/lib/actions/sync";

/**
 * Drift's Sync Now must run the one canonical production capture engine
 * (`captureProjectSnapshot`) rather than a second copy of GitHub fetching,
 * commit persistence, Deviation, and Foundation (docs/17 cleanup). The
 * locked-Blueprint guard stays at the Drift action layer.
 */
const { requireUserId, getProjectWithAccess, getLatestBlueprint, captureProjectSnapshot, trackEvent } =
  vi.hoisted(() => ({
    requireUserId: vi.fn(() => Promise.resolve("user1")),
    getProjectWithAccess: vi.fn(),
    getLatestBlueprint: vi.fn(),
    captureProjectSnapshot: vi.fn(),
    trackEvent: vi.fn(),
  }));

vi.mock("@/lib/db", () => ({ db: { select: vi.fn() } }));
vi.mock("@/lib/db/schema", () => ({
  commits: {},
  connectorCredentials: {},
  deviations: {},
  foundations: {},
  foundationViolations: {},
  snapshots: {},
}));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("@/lib/db/blueprint-utils", () => ({ getLatestBlueprint }));
vi.mock("@/lib/engine/capture", () => ({ captureProjectSnapshot }));
vi.mock("@/lib/utils/deviation-band", () => ({ deviationBand: vi.fn() }));
vi.mock("@/lib/engine/deviation-v2", () => ({ deviationForMessages: vi.fn() }));
vi.mock("@/lib/analytics/server", () => ({ trackEvent }));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: { GITHUB_SYNC: "github_sync" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  requireUserId.mockResolvedValue("user1");
  getProjectWithAccess.mockResolvedValue({ project: { id: "p1" }, workspaceId: "ws1" });
  getLatestBlueprint.mockResolvedValue({ content: "# Blueprint" });
});

describe("syncProjectAction uses the canonical capture engine", () => {
  it("delegates the capture and returns its Deviation result", async () => {
    captureProjectSnapshot.mockResolvedValue({
      ok: true,
      deviation: 0.42,
      band: "major",
      commits: 12,
      foundation: { ok: true, violations: 2 },
    });

    const result = await syncProjectAction("p1");

    expect(captureProjectSnapshot).toHaveBeenCalledWith("p1");
    expect(result).toEqual({
      ok: true,
      deviation: 0.42,
      band: "major",
      commits: 12,
      foundation: { ok: true, violations: 2 },
    });
    expect(trackEvent).toHaveBeenCalled();
  });

  it("keeps the locked-Blueprint guard and does not capture without one", async () => {
    getLatestBlueprint.mockResolvedValue(null);

    const result = await syncProjectAction("p1");

    expect(result).toEqual({ ok: false, code: "no_blueprint", error: "Lock your Blueprint first." });
    expect(captureProjectSnapshot).not.toHaveBeenCalled();
  });

  it("maps a canonical capture failure to the Sync error vocabulary", async () => {
    captureProjectSnapshot.mockResolvedValue({
      ok: false,
      code: "github_error",
      error: "GitHub could not be reached.",
    });

    const result = await syncProjectAction("p1");

    expect(result).toEqual({ ok: false, code: "github_error", error: "GitHub could not be reached." });
  });

  it("reports no_data when the capture produced no Deviation score", async () => {
    captureProjectSnapshot.mockResolvedValue({
      ok: true,
      deviation: null,
      band: null,
      commits: 3,
      foundation: { ok: true, violations: 0 },
    });

    const result = await syncProjectAction("p1");

    expect(result).toEqual({ ok: false, code: "no_data", error: "No commit messages to compare." });
  });
});