import { cookies } from "next/headers";

/** Shared key for the last-selected project (also written client-side by
 *  `usePersistedProject`, read here on server routes so a returning user gets
 *  their project preloaded before first paint instead of a picker flash). */
export const PERSISTED_PROJECT_COOKIE = "veben-project";

/** Shared key for the "open this project by default" preference (Settings →
 *  Projects). Mirrored to a cookie so server routes can preload it when there
 *  is neither an explicit `project` param nor a last-selected project. */
export const DEFAULT_PROJECT_COOKIE = "veben-default-project";

export async function readPersistedProjectCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(PERSISTED_PROJECT_COOKIE)?.value ?? null;
}

export async function readDefaultProjectCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(DEFAULT_PROJECT_COOKIE)?.value ?? null;
}

/** Resolves the active project id with the usual priority: explicit `project`
 *  param, then the last-selected project cookie, then the default-project
 *  cookie. Each candidate is validated against the available projects so a
 *  default pointing at another workspace (or a deleted project) is ignored. */
export async function resolveProjectId(
  requested: string | undefined,
  available: { id: string }[],
): Promise<string | null> {
  const has = (id: string | null | undefined): id is string => !!id && available.some((p) => p.id === id);
  if (has(requested)) return requested;
  const persisted = await readPersistedProjectCookie();
  if (has(persisted)) return persisted;
  const def = await readDefaultProjectCookie();
  if (has(def)) return def;
  return null;
}