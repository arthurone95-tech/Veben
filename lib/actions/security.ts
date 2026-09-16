"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(72, "New password must be 72 characters or fewer."),
});

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export async function changePasswordAction(input: ChangePasswordInput) {
  const user = await getUser();
  if (!user?.email) return { ok: false as const, error: "You must be signed in to do that." };

  const parsed = ChangePasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const supabase = await createClient();

  // Verify the current password before allowing the change (Settings → Security).
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.currentPassword,
  });
  if (signInError) return { ok: false as const, error: "Current password is incorrect." };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.newPassword });
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/settings");
  return { ok: true as const };
}