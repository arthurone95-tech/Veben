import { cookies } from "next/headers";

/** Shared key for the last-selected project (also written client-side by
 *  `usePersistedProject`, read here on server routes so a returning user gets
 *  their project preloaded before first paint instead of a picker flash). */
export const PERSISTED_PROJECT_COOKIE = "veben-project";

export async function readPersistedProjectCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(PERSISTED_PROJECT_COOKIE)?.value ?? null;
}