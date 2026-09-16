"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUserId } from "./auth";

const ProfileSchema = z.object({
  fullName: z.string().trim().max(100, "Name must be 100 characters or fewer."),
});

export type UpdateProfileInput = {
  fullName: string;
};

export async function updateProfileAction(input: UpdateProfileInput) {
  await requireUserId();
  const parsed = ProfileSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { full_name: parsed.data.fullName } });
  if (error) return { ok: false as const, error: error.message };

  revalidatePath("/settings");
  return { ok: true as const };
}