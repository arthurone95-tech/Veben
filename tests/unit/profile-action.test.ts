import { describe, expect, it, vi } from "vitest";
import { updateProfileAction } from "@/lib/actions/profile";

const { requireUserId, supabaseMock, createClient, revalidatePath } = vi.hoisted(() => {
  const requireUserId = vi.fn();
  const supabaseMock = { auth: { updateUser: vi.fn() } };
  const createClient = vi.fn(() => supabaseMock);
  const revalidatePath = vi.fn();
  return { requireUserId, supabaseMock, createClient, revalidatePath };
});

vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("next/cache", () => ({ revalidatePath }));

describe("updateProfileAction", () => {
  it("updates the name via Supabase user metadata", async () => {
    supabaseMock.auth.updateUser.mockResolvedValue({ error: null });

    const result = await updateProfileAction({ fullName: "Ada Lovelace" });

    expect(requireUserId).toHaveBeenCalled();
    expect(supabaseMock.auth.updateUser).toHaveBeenCalledWith({
      data: { full_name: "Ada Lovelace" },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/settings");
    expect(result).toEqual({ ok: true });
  });

  it("returns an error message when Supabase rejects the update", async () => {
    supabaseMock.auth.updateUser.mockResolvedValue({ error: { message: "boom" } });

    const result = await updateProfileAction({ fullName: "Ada" });

    expect(result).toEqual({ ok: false, error: "boom" });
  });
});