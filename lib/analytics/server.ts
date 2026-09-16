import { createHash } from "node:crypto";
import { PostHog } from "posthog-node";
import { isAnalyticsOptedOut } from "@/lib/analytics/opt-out";

/**
 * Privacy-safe, fail-safe server-side analytics (docs/16 §6, M2).
 *
 * - Disabled entirely when no PostHog key/host are configured, so the app
 *   works unchanged without analytics (docs/16 §14.3 operational requirement).
 * - Identity is the SHA-256 hash of the internal user id (a UUID), never an
 *   email address.
 * - Never throws: a PostHog failure must not affect the caller.
 * - Honours the per-device usage-analytics opt-out (Settings → Data & Privacy):
 *   an opted-out cookie means no event is captured.
 */

export type EventProperties = Record<string, string | number | boolean | null>;

let client: PostHog | null | undefined;

function getClient(): PostHog | null {
  if (client !== undefined) return client;
  const key = (process.env.POSTHOG_KEY ?? process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "").trim();
  const host = (process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "").trim();
  client = key && host ? new PostHog(key, { host }) : null;
  return client;
}

/** Deterministic, non-reversible internal-id hash used as the analytics identity. */
export function hashUserId(userId: string): string {
  return createHash("sha256").update(userId).digest("hex");
}

/**
 * Queue an event when analytics is configured and the user has not opted out.
 * Returns true when the event was queued, false when analytics is off, nobody
 * is identified, or the user opted out. Never throws.
 */
export async function trackEvent(
  event: string,
  properties: EventProperties = {},
  userId?: string | null,
): Promise<boolean> {
  try {
    const c = getClient();
    if (!c || !userId) return false;
    if (await isAnalyticsOptedOut()) return false;
    c.capture({
      distinctId: hashUserId(userId),
      event,
      properties,
    });
    return true;
  } catch {
    return false;
  }
}