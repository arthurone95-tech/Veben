import * as Sentry from "@sentry/nextjs";

/**
 * Server-side SDK init (docs/16 §7, M3). SENTRY_DSN is private (never exposed
 * to the client). Without it no events are sampled and the SDK remains inert
 * on the server.
 */
const dsn = (process.env.SENTRY_DSN ?? "").trim();

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: 0,
  });
}