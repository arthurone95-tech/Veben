"use client";

import { Button } from "@/components/ui/button";
import { StatusBanner } from "@/components/shared/status-banner";

/**
 * Route-level error boundary. Catches transient database / provider failures
 * during page renders and shows a calm, non-leaking state (no digests, no
 * stack traces, no raw provider output) with a retry action.
 */
export default function ErrorPage({ reset }: { reset: () => void }) {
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