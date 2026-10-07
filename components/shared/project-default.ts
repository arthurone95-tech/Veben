"use client";

/**
 * Client-side "open this project by default" preference (Settings → Projects).
 *
 * Mirrors the choice into a cookie (read by server routes in
 * `resolveProjectId`) and localStorage. The localStorage half is a client-side
 * fallback for renders that cannot see the cookie yet; persisting to both keeps
 * the two resolution paths consistent rather than letting them disagree.
 */

export const DEFAULT_PROJECT_KEY = "veben-default-project";
export const DEFAULT_PROJECT_COOKIE = "veben-default-project";
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

function readCookie(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)veben-default-project=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** Current stored default project id (cookie first, localStorage fallback). */
export function readStoredDefaultProject(): string | null {
  if (typeof window === "undefined") return null;
  return readCookie() ?? window.localStorage.getItem(DEFAULT_PROJECT_KEY);
}

/** Persists (or clears) the default project in both cookie and localStorage. */
export function writeStoredDefaultProject(projectId: string | null) {
  if (typeof window === "undefined") return;
  if (projectId) {
    const value = encodeURIComponent(projectId);
    document.cookie = `${DEFAULT_PROJECT_COOKIE}=${value}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
    window.localStorage.setItem(DEFAULT_PROJECT_KEY, projectId);
  } else {
    document.cookie = `${DEFAULT_PROJECT_COOKIE}=; path=/; max-age=0; samesite=lax`;
    window.localStorage.removeItem(DEFAULT_PROJECT_KEY);
  }
}