"use server";

import { getUser } from "@/lib/supabase/server";

/** Returns the authenticated user id or throws a generic unauthorized error. */
export async function requireUserId(): Promise<string> {
  const user = await getUser();
  if (!user?.id) throw new Error("You must be signed in to do that.");
  return user.id;
}