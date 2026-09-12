"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

/**
 * Header exit links for the public documentation. Always offers "Veben home";
 * once a signed-in session is detected client-side it also shows a
 * "Open dashboard" button so docs readers can get back into the app.
 */
export function DocsAccountLink() {
  const [signedIn, setSignedIn] = React.useState(false);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!cancelled) setSignedIn(Boolean(data.user));
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex items-center gap-3">
      <Link
        href="/"
        className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        Veben home
        <ExternalLinkIcon className="size-3.5" />
      </Link>
      {ready && signedIn ? (
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<a href="/projects" />}
          className="gap-1.5"
        >
          Open dashboard
        </Button>
      ) : null}
    </div>
  );
}