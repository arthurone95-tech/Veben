import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let adminClient: SupabaseClient | null = null;

/**
 * Service-role Supabase client for server-only privileged calls (admin Auth
 * lookups, e.g. resolving a workspace owner's email for alert emailing). Never
 * import this module from a client component. Returns null when the service
 * role key is not configured, so callers can degrade gracefully.
 */
export function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  if (!adminClient) {
    adminClient = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

/** Email of a user by id, or null when unavailable (no key, missing user). */
export async function getUserEmailById(userId: string): Promise<string | null> {
  const client = getAdminClient();
  if (!client) return null;
  try {
    const { data, error } = await client.auth.admin.getUserById(userId);
    if (error || !data?.user) return null;
    return data.user.email ?? null;
  } catch {
    return null;
  }
}