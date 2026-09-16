import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePasswordAction } from "@/lib/actions/security";

const { getUser } = vi.hoisted(() => {
  const getUser = vi.fn();
  return { getUser };
});

const signInWithPassword = vi.hoisted(() => vi.fn());
const updateUser = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { signInWithPassword, updateUser } }),
  getUser,
}));
vi.mock("next/cache", () => ({ revalidatePath }));

describe("changePasswordAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("verifies the current password and updates it", async () => {
    getUser.mockResolvedValue({ email: "ada@example.com" });
    signInWithPassword.mockResolvedValue({ error: null });
    updateUser.mockResolvedValue({ error: null });

    const result = await changePasswordAction({
      currentPassword: "old-password",
      newPassword: "new-password-1",
    });

    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "old-password",
    });
    expect(updateUser).toHaveBeenCalledWith({ password: "new-password-1" });
    expect(revalidatePath).toHaveBeenCalledWith("/settings");
    expect(result).toEqual({ ok: true });
  });

  it("rejects an incorrect current password", async () => {
    getUser.mockResolvedValue({ email: "ada@example.com" });
    signInWithPassword.mockResolvedValue({ error: { code: "invalid_credentials" } });

    const result = await changePasswordAction({
      currentPassword: "wrong",
      newPassword: "new-password-1",
    });

    expect(updateUser).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Current password is incorrect." });
  });

  it("rejects a new password that is too short", async () => {
    getUser.mockResolvedValue({ email: "ada@example.com" });

    const result = await changePasswordAction({
      currentPassword: "old-password",
      newPassword: "short",
    });

    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it("rejects when no user is signed in", async () => {
    getUser.mockResolvedValue(null);

    const result = await changePasswordAction({
      currentPassword: "old-password",
      newPassword: "new-password-1",
    });

    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "You must be signed in to do that." });
  });

  it("surfaces a Supabase update error", async () => {
    getUser.mockResolvedValue({ email: "ada@example.com" });
    signInWithPassword.mockResolvedValue({ error: null });
    updateUser.mockResolvedValue({ error: { message: "boom" } });

    const result = await changePasswordAction({
      currentPassword: "old-password",
      newPassword: "new-password-1",
    });

    expect(result).toEqual({ ok: false, error: "boom" });
  });
});