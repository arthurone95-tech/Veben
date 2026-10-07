/**
 * Cookie names for project preferences.
 *
 * Kept apart from `persisted-project.ts` because that module imports
 * `next/headers`, which is not available in the middleware runtime. Middleware
 * needs the name of the cookie it writes, not the helper that reads one.
 */

export const PERSISTED_PROJECT_COOKIE = "veben-project";
export const DEFAULT_PROJECT_COOKIE = "veben-default-project";