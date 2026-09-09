"use client";

import * as Sentry from "@sentry/nextjs";
import { Button } from "@/components/ui/button";
import { StatusBanner } from "@/components/shared/status-banner";

/**
 * Route-level error boundary. Catches transient database / provider failures
 * during page renders and shows a calm, non-leaking state (no digests, no
 * stack traces, no raw provider output) with a retry action. The error is
 * also reported to Veben's own Sentry when configured (docs/16 §7).
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    Sentry.captureException(error);
  }
  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 text-foreground">
      <div className="w-full max-w-md space-y-4">
        <StatusBanner tone="error">
          Something went wrong while loading this page. The service may be
          temporarily unavailable.
        </StatusBanner>
        <div className="flex justify-center">
          <Button onClick={() => reset()}>Try again</Button>
        </div>
      </div>
    </main>
  );
}