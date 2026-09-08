import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildTrace } from "@/lib/engine/trace";

const { dbMock, selectQueue } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn(() => selectQueue.shift() ?? []),
          })),
          limit: vi.fn(() => selectQueue.shift() ?? []),
        })),
      })),
    })),
  };
  return { dbMock, selectQueue };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  blueprints: {},
  commits: {},
  connectorCredentials: {},
  deployments: {},
  deviations: {},
  errorGroups: {},
  projects: {},
  snapshots: {},
}));

describe("buildTrace · no-snapshot regression (critical As-Built 500)", () => {
  beforeEach(() => {
    dbMock.select.mockClear();
    selectQueue.length = 0;
  });

  it("builds a commit-rooted trace when no snapshot exists instead of throwing", async () => {
    selectQueue.push([{ id: "p1", workspaceId: "ws1", repoUrl: null }]); // projects
    selectQueue.push([]); // snapshots (commit-sha fallback) -> none
    selectQueue.push([]); // blueprints -> none
    selectQueue.push([]); // commits -> none
    selectQueue.push([]); // deployments -> none
    selectQueue.push([]); // error groups -> none

    const trace = await buildTrace("p1", null, "abc123");

    expect(trace).not.toBeNull();
    expect(trace!.commitSha).toBe("abc123");
    expect(trace!.nodes.map((n) => n.key)).toEqual(["intent", "reason", "code", "deployment", "runtime"]);

    const reason = trace!.nodes[1];
    expect(reason.status).toBe("empty");
    expect(reason.items?.[0].value).toBe("No prompt evidence captured.");
  });

  it("returns null for an unknown project without querying further", async () => {
    selectQueue.push([]); // projects -> none

    const trace = await buildTrace("missing", null, null);

    expect(trace).toBeNull();
  });
});