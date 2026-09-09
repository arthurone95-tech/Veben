import * as Sentry from "@sentry/nextjs";

/**
 * Edge-runtime SDK init (docs/16 §7, M3). Middleware and edge routes only.
 * Gated on the private SENTRY_DSN like the server config.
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