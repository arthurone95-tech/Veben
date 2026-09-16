"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import posthog from "posthog-js";
import { APP_EVENTS } from "@/lib/analytics/events";
import { readStoredOptOut } from "@/components/shared/privacy-preference";

/**
 * Client-side analytics (docs/16 §6, M2).
 *
 * - Initialization is lazy and guarded: without NEXT_PUBLIC_POSTHOG_KEY /
 *   NEXT_PUBLIC_POSTHOG_HOST the provider renders children untouched and no
 *   network calls are made.
 * - Page views carry only the route path (no query strings), so workspace or
 *   project ids never leave the app.
 * - All calls are wrapped so analytics can never break the UI.
 * - The Settings → Data & Privacy opt-out disables init, page views, and
 *   client events entirely (readStoredOptOut, cookie + localStorage).
 */

const KEY = (process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "").trim();
const HOST = (process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "").trim();

let posthogClient: typeof posthog | null = null;

function initPosthog(): void {
  if (posthogClient) return;
  if (!KEY || !HOST) return;
  if (readStoredOptOut()) return;
  try {
    posthog.init(KEY, {
      api_host: HOST,
      capture_pageview: false,
      capture_pageleave: false,
      person_profiles: "identified_only",
    });
    posthogClient = posthog;
  } catch {
    // Analytics must never break the app.
  }
}

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    initPosthog();
  }, []);
  return <>{children}</>;
}

/** Captures a page view on route changes (path only). */
export function PostHogPageView() {
  const pathname = usePathname();
  React.useEffect(() => {
    initPosthog();
    if (!posthogClient || !pathname) return;
    if (readStoredOptOut()) return;
    try {
      posthogClient.capture(APP_EVENTS.PAGEVIEW, { path: pathname });
    } catch {
      // noop
    }
  }, [pathname]);
  return null;
}

/** Fail-safe client event tracking. Returns true when the event was queued. */
export function trackClientEvent(
  event: string,
  properties: Record<string, string | number | boolean | null> = {},
): boolean {
  if (typeof window === "undefined") return false;
  initPosthog();
  if (!posthogClient) return false;
  if (readStoredOptOut()) return false;
  try {
    posthogClient.capture(event, properties);
    return true;
  } catch {
    return false;
  }
}