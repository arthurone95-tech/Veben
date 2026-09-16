"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/**
 * Header back control for the public documentation. Restores the exact page
 * the reader was on before entering the docs (carried as `?from=` by the app
 * shell's Help/Support link), so it returns to Drift, As-Built, Connections,
 * etc. Falls back to the previous navigation entry when the `from` target is
 * missing, and to the app default (dashboard / Veben home) only when there is
 * no history either.
 */
export function DocsBackButton() {
  const router = useRouter();
  const [signedIn, setSignedIn] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!cancelled) setSignedIn(Boolean(data.user));
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function goBack() {
    const from = new URLSearchParams(window.location.search).get("from");
    if (from && from.startsWith("/") && !from.startsWith("//")) {
      router.push(from);
      return;
    }
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push(signedIn ? "/projects" : "/");
    }
  }

  return (
    <button
      type="button"
      onClick={goBack}
      aria-label="Go back"
      className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <ChevronLeftIcon className="size-5" />
    </button>
  );
}