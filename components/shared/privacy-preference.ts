"use client";

/**
 * Client-side usage-analytics opt-out (Settings → Data & Privacy).
 *
 * Mirrored into a cookie (read by the server-side trackEvent so opted-out
 * users stop generating server events too) and localStorage (read by the
 * PostHog provider so no client capture or init happens). Like the theme and
 * default-project preferences, the cookie path is shared with server routes.
 */

export const ANALYTICS_OPT_OUT_KEY = "veben-analytics-opt-out";
export const ANALYTICS_OPT_OUT_COOKIE = "veben-analytics-opt-out";
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

function readCookie(): string | null {
  const value = document.cookie.match(/(?:^|;\s*)veben-analytics-opt-out=([^;]*)/);
  return value ? decodeURIComponent(value[1]) : null;
}

/** Current opt-out state (cookie first, localStorage fallback). */
export function readStoredOptOut(): boolean {
  if (typeof window === "undefined") return false;
  const cookie = readCookie();
  if (cookie !== null) return cookie === "1";
  return window.localStorage.getItem(ANALYTICS_OPT_OUT_KEY) === "1";
}

/** Persists (or clears) the analytics opt-out in both cookie and localStorage. */
export function writeStoredOptOut(optedOut: boolean) {
  if (typeof window === "undefined") return;
  const value = optedOut ? "1" : "0";
  document.cookie = `${ANALYTICS_OPT_OUT_COOKIE}=${value}; path=/; max-age=${optedOut ? COOKIE_MAX_AGE : 0}; samesite=lax`;
  if (optedOut) {
    window.localStorage.setItem(ANALYTICS_OPT_OUT_KEY, "1");
  } else {
    window.localStorage.removeItem(ANALYTICS_OPT_OUT_KEY);
  }
}