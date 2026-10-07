import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureAsBuiltAction } from "@/lib/actions/inspect";

/**
 * The action layer is where authorization lives, so this is where "an inspection
 * ref for Project A cannot be used against Project B" is decided. The ref itself
 * is request-scoped: it is passed to `captureProjectSnapshot` and nowhere else,
 * and it never touches the project record.
 */
const {
  captureProjectSnapshot,
  requireUserId,
  getProjectWithAccess,
  revalidatePath,
  trackEvent,
  dbMock,
} = vi.hoisted(() => ({
  captureProjectSnapshot: vi.fn(),
  requireUserId: vi.fn(async () => "user1"),
  getProjectWithAccess: vi.fn(),
  revalidatePath: vi.fn(),
  trackEvent: vi.fn(async () => undefined),
  dbMock: { select: vi.fn(), insert: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  commits: {},
  deployments: {},
  deviations: {},
  errorGroups: {},
  foundations: {},
  foundationViolations: {},
  inspections: {},
  snapshots: {},
  projects: {},
}));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getProjectWithAccess }));
vi.mock("@/lib/engine/capture", () => ({
  captureProjectSnapshot,
  getLatestSnapshotRow: vi.fn(),
  getInspectionSnapshotRows: vi.fn(),
}));
vi.mock("@/lib/engine/inspect", () => ({ createInspectionRecord: vi.fn() }));
vi.mock("@/lib/engine/trace", () => ({ buildTrace: vi.fn() }));
vi.mock("@/lib/utils/deviation-band", () => ({ deviationBand: vi.fn() }));
vi.mock("@/lib/utils/as-built-snapshots", () => ({ buildAsBuiltSnapshotRows: vi.fn() }));
vi.mock("@/lib/utils/snapshot-commits", () => ({ commitsFromSnapshotMetadata: vi.fn() }));
vi.mock("@/lib/analytics/server", () => ({ trackEvent }));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: { ASBUILT_CAPTURE: "asbuilt_capture" } }));
vi.mock("next/cache", () => ({ revalidatePath }));

describe("captureAsBuiltAction · request-scoped inspection ref", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserId.mockResolvedValue("user1");
    getProjectWithAccess.mockResolvedValue({ project: { id: "p1" }, workspaceId: "ws1" });
    captureProjectSnapshot.mockResolvedValue({
      ok: true,
      snapshotId: "snap1",
      commitSha: "abc",
      deploymentId: null,
      deviation: null,
      deviationId: null,
      band: null,
      commits: 1,
      partial: false,
      unavailable: [],
    });
  });

  it("passes the inspection ref through to the capture engine", async () => {
    const result = await captureAsBuiltAction("p1", { inspectionRef: "feature/foundation-resolution-3" });

    expect(result.ok).toBe(true);
    expect(captureProjectSnapshot).toHaveBeenCalledWith("p1", { inspectionRef: "feature/foundation-resolution-3" });
  });

  it("uses production (null ref) when no inspection ref is supplied", async () => {
    await captureAsBuiltAction("p1");

    expect(captureProjectSnapshot).toHaveBeenCalledWith("p1", { inspectionRef: null });
  });

  it("refuses the capture when the caller has no access to the project", async () => {
    getProjectWithAccess.mockResolvedValue(null);

    const result = await captureAsBuiltAction("p2", { inspectionRef: "feature/foundation-resolution-3" });

    expect(result).toEqual({ ok: false, error: "Project not found." });
    // Project isolation: an inspection ref for another project never reaches the
    // engine, and no snapshot can be recorded.
    expect(captureProjectSnapshot).not.toHaveBeenCalled();
  });
});