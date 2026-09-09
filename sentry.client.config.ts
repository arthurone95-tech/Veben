"use client";

import * as Sentry from "@sentry/nextjs";

/**
 * Client-side SDK init (docs/16 §7, M3). Guards against running without a DSN:
 * NEXT_PUBLIC_SENTRY_DSN is inlined at build time, so analytics-free and
 * monitoring-free environments never initialize the SDK.
 */
const dsn = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: 0,
  });
}