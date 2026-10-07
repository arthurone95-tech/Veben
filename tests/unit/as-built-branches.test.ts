import { beforeEach, describe, expect, it, vi } from "vitest";
import { listProjectBranchesAction } from "@/lib/actions/inspect";

/**
 * Ref Capture must offer the connected repository's actual branches, read
 * server-side. Credentials are decrypted in the action and only branch names
 * cross back to the browser (docs/14 #104 and the Drift/As-Built cleanup).
 */
const { queryQueue, dbMock, requireUserId, getProjectWithAccess, listRepositoryBranches, decryptSecret } =
  vi.hoisted(() => {
    const queryQueue: unknown[][] = [];
    const chain = () => {
      const t: Record<string, unknown> = {};
      t.from = () => t;
      t.where = () => t;
      t.orderBy = () => t;
      t.limit = () => queryQueue.shift() ?? [];
      return t;
    };
    return {
      queryQueue,
      dbMock: { select: vi.fn(() => ({ from: vi.fn(() => chain()) })) },
      requireUserId: vi.fn(() => Promise.resolve("user1")),
      getProjectWithAccess: vi.fn(),
      listRepositoryBranches: vi.fn(),
      decryptSecret: vi.fn(() => Promise.resolve("ghp_token")),
    };
  });

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  commits: {},
  connectorCredentials: { workspaceId: {}, provider: {}, accessToken: {} },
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
vi.mock("@/lib/connectors/github", () => ({ listRepositoryBranches }));
vi.mock("@/lib/connectors/credentials", () => ({ decryptSecret }));
vi.mock("@/lib/engine/capture", () => ({
  captureProjectSnapshot: vi.fn(),
  getInspectionSnapshotRows: vi.fn(),
  getLatestSnapshotRow: vi.fn(),
}));
vi.mock("@/lib/engine/inspect", () => ({ createInspectionRecord: vi.fn() }));
vi.mock("@/lib/engine/trace", () => ({ buildTrace: vi.fn() }));
vi.mock("@/lib/utils/deviation-band", () => ({ deviationBand: vi.fn() }));
vi.mock("@/lib/utils/as-built-snapshots", () => ({ buildAsBuiltSnapshotRows: vi.fn() }));
vi.mock("@/lib/utils/snapshot-commits", () => ({ commitsFromSnapshotMetadata: vi.fn() }));
vi.mock("@/lib/analytics/server", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

beforeEach(() => {
  queryQueue.length = 0;
  vi.clearAllMocks();
  requireUserId.mockResolvedValue("user1");
  decryptSecret.mockResolvedValue("ghp_token");
  getProjectWithAccess.mockResolvedValue({
    project: { id: "p1", repoUrl: "https://github.com/acme/app" },
    workspaceId: "ws1",
  });
  listRepositoryBranches.mockResolvedValue({
    branches: [{ name: "main" }, { name: "feature/foundation-resolution-3" }],
    complete: true,
    detail: "",
  });
});

describe("listProjectBranchesAction", () => {
  it("returns the repository's actual branch names", async () => {
    queryQueue.push([{ accessToken: "enc" }]);

    const result = await listProjectBranchesAction("p1");

    expect(result).toEqual({
      ok: true,
      branches: ["main", "feature/foundation-resolution-3"],
      complete: true,
      detail: "",
    });
    expect(listRepositoryBranches).toHaveBeenCalledWith("ghp_token", { owner: "acme", repo: "app" });
  });

  it("rejects a project outside the caller's access", async () => {
    getProjectWithAccess.mockResolvedValue(null);

    const result = await listProjectBranchesAction("other");

    expect(result.ok).toBe(false);
    expect(listRepositoryBranches).not.toHaveBeenCalled();
  });

  it("reports a missing repository instead of guessing branches", async () => {
    getProjectWithAccess.mockResolvedValue({ project: { id: "p1", repoUrl: null }, workspaceId: "ws1" });

    const result = await listProjectBranchesAction("p1");

    expect(result).toEqual({ ok: false, error: "This project has no repository URL." });
    expect(listRepositoryBranches).not.toHaveBeenCalled();
  });

  it("reports a missing GitHub connection", async () => {
    queryQueue.push([]);

    const result = await listProjectBranchesAction("p1");

    expect(result).toEqual({ ok: false, error: "Connect GitHub first." });
  });
});