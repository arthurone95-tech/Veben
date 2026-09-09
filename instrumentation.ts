import * as Sentry from "@sentry/nextjs";

/**
 * Next.js instrumentation (docs/16 §7, M3).
 *
 * - `register` initializes the SDK for the node and edge runtimes (each config
 *   module self-guards on SENTRY_DSN, so Sentry stays inert without a DSN).
 * - `onRequestError` forwards Next.js request errors to Sentry. It is always
 *   exported so the contract stays valid, and checks the DSN at call time so a
 *   monitoring-free build never forwards anything.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export function onRequestError(...args: Parameters<typeof Sentry.captureRequestError>) {
  if (process.env.SENTRY_DSN) {
    Sentry.captureRequestError(...args);
  }
}