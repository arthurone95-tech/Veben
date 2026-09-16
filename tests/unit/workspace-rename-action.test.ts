import { beforeEach, describe, expect, it, vi } from "vitest";
import { renameWorkspaceAction } from "@/lib/actions/workspaces";

const { requireUserId, getOwnedWorkspaceOrNull, dbMock, revalidatePath } = vi.hoisted(() => {
  const requireUserId = vi.fn();
  const getOwnedWorkspaceOrNull = vi.fn();
  const revalidatePath = vi.fn();
  const thenable = () => ({
    then: (resolve: (v: unknown) => void) => resolve([]),
  });
  const dbMock = {
    update: vi.fn((_topic?: unknown) => ({
      set: vi.fn((_values?: unknown) => ({ where: vi.fn((_condition?: unknown) => thenable()) })),
    })),
  };
  return { requireUserId, getOwnedWorkspaceOrNull, dbMock, revalidatePath };
});

vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({ getOwnedWorkspaceOrNull }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/db", () => ({ db: dbMock }));

const WS_ID = "b9f89307-4be6-412a-833a-4a10ab0cfd06";

describe("renameWorkspaceAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renames an owned workspace", async () => {
    requireUserId.mockResolvedValue("u1");
    getOwnedWorkspaceOrNull.mockResolvedValue({ id: WS_ID, ownerId: "u1" });

    const result = await renameWorkspaceAction({ workspaceId: WS_ID, name: "New Name" });

    expect(getOwnedWorkspaceOrNull).toHaveBeenCalledWith("u1", WS_ID);
    expect(dbMock.update).toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/settings");
    expect(result).toEqual({ ok: true, workspace: { id: WS_ID, name: "New Name" } });
  });

  it("rejects renaming a workspace the user does not own", async () => {
    requireUserId.mockResolvedValue("u1");
    getOwnedWorkspaceOrNull.mockResolvedValue(null);

    const result = await renameWorkspaceAction({ workspaceId: WS_ID, name: "New Name" });

    expect(dbMock.update).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Workspace not found." });
  });

  it("rejects invalid input", async () => {
    requireUserId.mockResolvedValue("u1");

    const result = await renameWorkspaceAction({ workspaceId: WS_ID, name: "" });

    expect(dbMock.update).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });
});