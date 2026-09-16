import { cookies } from "next/headers";

/**
 * Server-side usage-analytics opt-out (Settings → Data & Privacy).
 *
 * The cookie name is duplicated from `components/shared/privacy-preference.ts`
 * on purpose: that module is "use client" and must not leak Next headers into
 * the client bundle. `trackEvent` consults this before capturing so an opted
 * out user stops generating server-side events as well as client-side ones.
 */

export const ANALYTICS_OPT_OUT_COOKIE = "veben-analytics-opt-out";

/** True when the requester has opted out of usage analytics. Never throws:
 *  outside a request scope (unit tests, background jobs) defaults to false. */
export async function isAnalyticsOptedOut(): Promise<boolean> {
  try {
    const store = await cookies();
    return store.get(ANALYTICS_OPT_OUT_COOKIE)?.value === "1";
  } catch {
    return false;
  }
}