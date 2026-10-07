import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAsBuiltAction } from "@/lib/actions/inspect";

/**
 * The As-Built read is where canonical-production protection is observable
 * (docs/14 #104). A production read must never call the inspection reader; an
 * inspection read must resolve exactly the requested ref and present that ref's
 * own capture, with no canonical deployments/runtime errors.
 */
const {
  requireUserId,
  getProjectWithAccess,
  getInspectionSnapshotRows,
  buildAsBuiltSnapshotRows,
  commitsFromSnapshotMetadata,
  queryResult,
  dbMock,
} = vi.hoisted(() => {
  const queryResult: unknown[][] = [];
  const chain = () => {
    const t: Record<string, unknown> = {};
    t.where = () => t;
    t.leftJoin = () => t;
    t.orderBy = () => t;
    t.limit = () => queryResult.shift() ?? [];
    t.then = (resolve: (v: unknown) => void) => resolve(queryResult.shift() ?? []);
    return t;
  };
  const dbMock = {
    select: vi.fn(() => ({ from: vi.fn(() => chain()) })),
    insert: vi.fn(),
    update: vi.fn(),
  };
  return {
    requireUserId: vi.fn(async () => "user1"),
    getProjectWithAccess: vi.fn(),
    getInspectionSnapshotRows: vi.fn(),
    buildAsBuiltSnapshotRows: vi.fn(() => []),
    commitsFromSnapshotMetadata: vi.fn(() => []),
    queryResult,
    dbMock,
  };
});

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
  captureProjectSnapshot: vi.fn(),
  getInspectionSnapshotRows,
  getLatestSnapshotRow: vi.fn(),
}));
vi.mock("@/lib/engine/inspect", () => ({ createInspectionRecord: vi.fn() }));
vi.mock("@/lib/engine/trace", () => ({ buildTrace: vi.fn() }));
vi.mock("@/lib/utils/deviation-band", () => ({ deviationBand: vi.fn() }));
vi.mock("@/lib/utils/as-built-snapshots", () => ({ buildAsBuiltSnapshotRows }));
vi.mock("@/lib/utils/snapshot-commits", () => ({ commitsFromSnapshotMetadata }));
vi.mock("@/lib/analytics/server", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: { ASBUILT_CAPTURE: "asbuilt_capture" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const INSPECTION_REF = "feature/foundation-resolution-3";

describe("getAsBuiltAction · source isolation (docs/14 #104)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryResult.length = 0;
    requireUserId.mockResolvedValue("user1");
    getProjectWithAccess.mockResolvedValue({ project: { id: "p1" }, workspaceId: "ws1" });
    buildAsBuiltSnapshotRows.mockReturnValue([]);
    commitsFromSnapshotMetadata.mockReturnValue([]);
    getInspectionSnapshotRows.mockResolvedValue([]);
  });

  it("reads production and never consults the inspection store when no ref is given", async () => {
    // Production makes several project-scoped queries; all return empty here.
    queryResult.push([], [], [], [], []);

    const view = await getAsBuiltAction("p1");

    expect(view?.source).toBe("production");
    expect(view?.inspectionRef).toBeNull();
    expect(getInspectionSnapshotRows).not.toHaveBeenCalled();
  });

  it("reads exactly the requested inspection ref, not the newest project snapshot", async () => {
    getInspectionSnapshotRows.mockResolvedValue([
      {
        id: "ins1",
        projectId: "p1",
        commitSha: "abc123",
        deploymentId: null,
        metadata: { source: "inspection", inspectionRef: INSPECTION_REF, foundation: [{ rule: "x" }, { rule: "y" }] },
        source: "inspection",
        sourceRef: INSPECTION_REF,
        capturedAt: new Date("2026-10-06T09:00:00Z"),
      },
    ]);
    queryResult.push([]); // deviations for the inspection snapshots

    const view = await getAsBuiltAction("p1", { inspectionRef: INSPECTION_REF });

    expect(view?.source).toBe("inspection");
    expect(view?.inspectionRef).toBe(INSPECTION_REF);
    expect(getInspectionSnapshotRows).toHaveBeenCalledWith("p1", INSPECTION_REF, 8);
    // Inspection Foundation breaches come from the inspection snapshot itself.
    expect(view?.foundationBreaches).toBe(2);
    // Deployments and runtime errors are production facts and are never read
    // for an inspection.
    expect(view?.deployments).toEqual([]);
    expect(view?.errorGroups).toEqual([]);
  });

  it("returns an empty inspection view when the ref has no capture yet", async () => {
    getInspectionSnapshotRows.mockResolvedValue([]);

    const view = await getAsBuiltAction("p1", { inspectionRef: INSPECTION_REF });

    expect(view?.source).toBe("inspection");
    expect(view?.inspectionRef).toBe(INSPECTION_REF);
    expect(view?.capture).toBeNull();
    expect(view?.snapshots).toEqual([]);
    expect(view?.foundationBreaches).toBe(0);
  });
});