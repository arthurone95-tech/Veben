"use client";

import * as React from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type GuideProvider = "github" | "vercel" | "sentry";

const PROVIDER_META: Record<
  GuideProvider,
  { title: string; secretEnv: string; secretName: string; location: string; events: string }
> = {
  github: {
    title: "GitHub",
    secretEnv: "GITHUB_WEBHOOK_SECRET",
    secretName: "GitHub webhook secret",
    location: "GitHub repository → Settings → Webhooks → Add webhook",
    events: "push",
  },
  vercel: {
    title: "Vercel",
    secretEnv: "VERCEL_WEBHOOK_SECRET",
    secretName: "Vercel webhook secret",
    location: "Vercel project → Settings → Webhooks",
    events: "deployment",
  },
  sentry: {
    title: "Sentry",
    secretEnv: "SENTRY_WEBHOOK_SECRET",
    secretName: "Sentry webhook secret",
    location: "Sentry → Settings → Internal Integrations → Create internal integration",
    events: "issue",
  },
};

/** Step-by-step instructions for registering a provider webhook with Veben. */
export function WebhookGuide({
  open,
  onOpenChange,
  provider,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: GuideProvider;
}) {
  const [copied, setCopied] = React.useState(false);
  const meta = PROVIDER_META[provider];
  const endpoint = typeof window !== "undefined" ? `${window.location.origin}/api/webhooks/${provider}` : "";

  React.useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  async function copyEndpoint() {
    try {
      await navigator.clipboard?.writeText(endpoint);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard permission failures
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Configure {meta.title} webhook</DialogTitle>
          <DialogDescription>
            Webhooks keep As-Built deployment and error data fresh without manual syncs.
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-4 text-sm">
          <li className="space-y-1.5">
            <p className="font-medium">
              <span className="mr-1.5 text-muted-foreground">1.</span>Copy this endpoint
            </p>
            <div className="flex gap-2">
              <Input value={endpoint} readOnly onClick={(e) => (e.target as HTMLInputElement).select()} />
              <Button variant="outline" size="sm" onClick={copyEndpoint} aria-label="Copy webhook endpoint">
                {copied ? <CheckIcon /> : <CopyIcon />}
              </Button>
            </div>
          </li>
          <li className="space-y-1.5">
            <p className="font-medium">
              <span className="mr-1.5 text-muted-foreground">2.</span>Add the webhook at {meta.location}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Content type: application/json</li>
              <li>Events: {meta.events}</li>
            </ul>
          </li>
          <li className="space-y-1.5">
            <p className="font-medium">
              <span className="mr-1.5 text-muted-foreground">3.</span>Set the {meta.secretName} secret
            </p>
            <p className="text-muted-foreground">
              Set the <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{meta.secretEnv}</code>{" "}
              environment variable to the same value the provider sends as its webhook secret, then redeploy the app.
            </p>
          </li>
        </ol>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}