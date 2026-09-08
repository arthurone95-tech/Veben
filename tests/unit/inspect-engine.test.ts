import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInspectionRecord } from "@/lib/engine/inspect";
import type { TraceResult } from "@/lib/engine/trace";

const { dbMock, selectQueue, insertRows, buildTraceMock } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const insertRows: unknown[] = [];
  const buildTraceMock = vi.fn();
  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({ limit: vi.fn(() => selectQueue.shift() ?? []) })),
          limit: vi.fn(() => selectQueue.shift() ?? []),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({ returning: vi.fn(() => insertRows) })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => undefined) })),
    })),
  };
  return { dbMock, selectQueue, insertRows, buildTraceMock };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  blueprints: {},
  commits: {},
  connectorCredentials: {},
  deployments: {},
  deviations: {},
  errorGroups: {},
  inspections: {},
  projects: {},
  snapshots: {},
}));
vi.mock("@/lib/engine/trace", () => ({ buildTrace: buildTraceMock }));
vi.mock("@/lib/engine/capture", () => ({ getLatestSnapshotRow: vi.fn() }));

function trace(over: Partial<TraceResult> = {}): TraceResult {
  return { nodes: [], commitSha: "abc123", deviationId: "dev-1", ...over };
}

describe("createInspectionRecord · idempotency", () => {
  beforeEach(() => {
    dbMock.select.mockClear();
    dbMock.insert.mockClear();
    dbMock.update.mockClear();
    buildTraceMock.mockReset();
    selectQueue.length = 0;
    insertRows.length = 0;
  });

  it("reuses an open deviation inspection instead of inserting a duplicate", async () => {
    buildTraceMock.mockResolvedValue(trace({ deviationId: "dev-1", commitSha: "abc123" }));
    selectQueue.push([{ id: "insp-existing" }]);

    const { inspection } = await createInspectionRecord("p1", "dev-1", "drift");

    expect(inspection?.id).toBe("insp-existing");
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(dbMock.update).toHaveBeenCalled();
  });

  it("reuses an open commit inspection when no deviation exists", async () => {
    buildTraceMock.mockResolvedValue(trace({ deviationId: null, commitSha: "abc123" }));
    selectQueue.push([{ id: "insp-existing" }]);

    const { inspection } = await createInspectionRecord("p1", null, "drift", "abc123");

    expect(inspection?.id).toBe("insp-existing");
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("inserts a new inspection when no open one exists", async () => {
    buildTraceMock.mockResolvedValue(trace({ deviationId: "dev-9", commitSha: "def456" }));
    selectQueue.push([]);
    insertRows.push({ id: "insp-new" });

    const { inspection } = await createInspectionRecord("p1", "dev-9", "drift");

    expect(inspection?.id).toBe("insp-new");
    expect(dbMock.insert).toHaveBeenCalled();
    expect(dbMock.update).toHaveBeenCalled(); // links deviation -> inspection
  });

  it("returns nulls when no trace can be built and never touches the db", async () => {
    buildTraceMock.mockResolvedValue(null);

    const result = await createInspectionRecord("p1", "dev-1", "drift");

    expect(result).toEqual({ trace: null, inspection: null });
    expect(dbMock.insert).not.toHaveBeenCalled();
    expect(buildTraceMock).toHaveBeenCalledWith("p1", "dev-1", undefined);
  });
});