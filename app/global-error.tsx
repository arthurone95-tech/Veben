"use client";

import * as Sentry from "@sentry/nextjs";

/**
 * Root error boundary (docs/16 §7, M3). Renders only when the root layout
 * itself fails to render, so it must carry its own <html>/<body>. The user
 * never sees stack traces or internal details; Sentry (when configured)
 * receives the error for Veben's own monitoring.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    Sentry.captureException(error);
  }

  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#09090b", color: "#fafafa", fontFamily: "system-ui, sans-serif" }}>
        <main
          style={{
            minHeight: "100svh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1.5rem",
          }}
        >
          <div style={{ maxWidth: "28rem", textAlign: "center" }}>
            <p style={{ fontSize: "1.05rem", fontWeight: 600 }}>Something went wrong</p>
            <p style={{ color: "#a1a1aa", marginTop: "0.5rem" }}>
              The app hit an unexpected error. Try refreshing the page.
            </p>
          </div>
        </main>
      </body>
    </html>
  );
}