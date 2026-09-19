"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRightIcon, CableIcon, PlugIcon, TriangleAlertIcon, Loader2Icon } from "lucide-react";
import { revokeProviderAction, type ProviderStatus } from "@/lib/actions/connections";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBanner } from "@/components/shared/status-banner";
import { GitHubMark } from "@/components/shared/github-mark";
import { VercelMark } from "@/components/shared/vercel-mark";
import { SentryMark } from "@/components/shared/sentry-mark";
import { EmptyState } from "@/components/shared/empty-state";
import { WorkspaceSwitcherInline } from "@/components/projects/workspace-switcher-inline";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TokenConnectDialog } from "./token-dialog";
import { WebhookGuide } from "./webhook-guide";
import { cn } from "cn";

const GITHUB_SCOPES = ["read:user"];

type DialogState = { provider: "vercel" | "sentry" } | null;

export function ConnectionsPage({
  workspaces,
  workspaceId,
  statuses,
}: {
  workspaces: { id: string; name: string }[];
  workspaceId: string | null;
  statuses: ProviderStatus[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [revokingProvider, setRevokingProvider] = React.useState<"github" | "vercel" | "sentry" | null>(null);
  const [confirmProvider, setConfirmProvider] = React.useState<"github" | "vercel" | "sentry" | null>(null);
  const [dialog, setDialog] = React.useState<DialogState>(null);
  const [banner, setBanner] = React.useState<string | null>(null);
  const [webhooksFor, setWebhooksFor] = React.useState<"github" | "vercel" | "sentry" | null>(null);

  const errorParam = searchParams.get("error");
  const notConfigured = errorParam === "not_configured";
  const oauthFailed = errorParam === "oauth_failed";
  const connectedParam = searchParams.get("connected");

  React.useEffect(() => {
    if (notConfigured) setBanner("GitHub OAuth is not configured. Ask the workspace owner to set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.");
    if (oauthFailed) setBanner("GitHub authorization failed. Try again.");
    if (connectedParam === "1") {
      setBanner("GitHub connected.");
      router.replace(`/connections?ws=${workspaceId ?? ""}`);
    }
  }, [notConfigured, oauthFailed, connectedParam, workspaceId, router]);

  const github = statuses.find((s) => s.provider === "github") ?? null;
  const vercel = statuses.find((s) => s.provider === "vercel") ?? null;
  const sentry = statuses.find((s) => s.provider === "sentry") ?? null;

  function changeWorkspace(id: string) {
    setBanner(null);
    router.push(`/connections?ws=${id}`);
    router.refresh();
  }

  async function revoke(provider: "github" | "vercel" | "sentry") {
    if (!workspaceId) return;
    setRevokingProvider(provider);
    const result = await revokeProviderAction(workspaceId, provider);
    if (result.ok) {
      setConfirmProvider(null);
      router.refresh();
    } else {
      setBanner(result.error);
      setConfirmProvider(null);
    }
    setRevokingProvider(null);
  }

  if (!workspaceId) {
    return (
      <EmptyState
        icon={<PlugIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace, then connect data sources like GitHub, Vercel, and Sentry."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Connections</h1>
        <WorkspaceSwitcherInline
          workspaces={workspaces}
          value={workspaceId}
          onChange={changeWorkspace}
        />
      </div>

      {banner ? <StatusBanner tone="error">{banner}</StatusBanner> : null}
      {[github, vercel, sentry].some((s) => s?.connected && s.health === "unavailable") ? (
        <StatusBanner tone="warning">
          Unavailable - API rate limit exceeded.
        </StatusBanner>
      ) : null}

      <GitHubCard
        github={github}
        workspaceId={workspaceId}
        onRevoke={() => setConfirmProvider("github")}
        onWebhooks={() => setWebhooksFor("github")}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <TokenProviderCard
          icon={<VercelMark className="size-5" />}
          title="Vercel"
          description="Deployment snapshots for As-Built."
          status={vercel}
          scopeLabel="Team + project"
          onConnect={() => setDialog({ provider: "vercel" })}
          onRevoke={() => setConfirmProvider("vercel")}
          onWebhooks={() => setWebhooksFor("vercel")}
        />
        <TokenProviderCard
          icon={<SentryMark className="size-5" />}
          title="Sentry"
          description="Runtime error telemetry for Inspect."
          status={sentry}
          scopeLabel="Org + project"
          onConnect={() => setDialog({ provider: "sentry" })}
          onRevoke={() => setConfirmProvider("sentry")}
          onWebhooks={() => setWebhooksFor("sentry")}
        />
      </div>

      <TokenConnectDialog
        provider={dialog?.provider ?? "vercel"}
        workspaceId={workspaceId}
        open={dialog !== null}
        onOpenChange={(open) => setDialog(open ? dialog : null)}
        onConnected={() => setWebhooksFor(dialog?.provider ?? null)}
      />

      <WebhookGuide
        open={webhooksFor !== null}
        onOpenChange={(open) => setWebhooksFor(open ? webhooksFor : null)}
        provider={webhooksFor ?? "github"}
      />

      <RevokeDialog
        open={confirmProvider !== null}
        provider={confirmProvider ?? "github"}
        revoking={revokingProvider === confirmProvider}
        onOpenChange={(open) => setConfirmProvider(open ? confirmProvider : null)}
        onConfirm={() => confirmProvider && revoke(confirmProvider)}
      />
    </div>
  );
}

function GitHubCard({
  github,
  workspaceId,
  onRevoke,
  onWebhooks,
}: {
  github: ProviderStatus | null;
  workspaceId: string;
  onRevoke: () => void;
  onWebhooks: () => void;
}) {
  const connected = github?.connected ?? false;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg border border-border bg-muted">
            <GitHubMark />
          </span>
          <div>
            <CardTitle className="text-lg font-medium">GitHub</CardTitle>
            <CardDescription>Read-only repository data for As-Built + Deviation.</CardDescription>
          </div>
        </div>
        <Badge variant={connected ? "default" : "outline"} className={cn(connected && "bg-on-track/15 text-on-track")}>
          {connected ? "Connected" : "Not connected"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {!connected ? (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">
              Authorize read-only access to measure intent against your repositories.
            </p>
            <Button
              nativeButton={false}
              render={<a href={`/api/connectors/github/oauth?ws=${workspaceId}`} />}
            >
              <PlugIcon />
              Connect GitHub
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {github?.account ? (
              <div className="flex items-center gap-3">
                <Avatar className="size-9">
                  {github.account.avatarUrl ? <AvatarImage src={github.account.avatarUrl} alt="GitHub avatar" /> : null}
                  <AvatarFallback>{github.account.login.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">{github.account.login}</p>
                  <p className="text-xs text-muted-foreground">
                    Health: {github.health === "ok" ? "OK" : "Unavailable"}
                  </p>
                </div>
              </div>
            ) : null}
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Scopes</p>
              <div className="flex flex-wrap gap-1.5">
                {GITHUB_SCOPES.map((s) => (
                  <Badge key={s} variant="outline" className="font-mono text-[11px]">
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" onClick={onWebhooks}>
                <CableIcon />
                Configure webhooks
              </Button>
              <Button
                variant="outline"
                nativeButton={false}
                render={<a href={`/drift${workspaceId ? `?ws=${workspaceId}` : ""}`} />}
              >
                <ArrowUpRightIcon />
                Open Drift
              </Button>
              <Button variant="destructive" onClick={onRevoke}>
                <TriangleAlertIcon />
                Revoke
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function TokenProviderCard({
  icon,
  title,
  description,
  status,
  scopeLabel,
  onConnect,
  onRevoke,
  onWebhooks,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  status: ProviderStatus | null;
  scopeLabel: string;
  onConnect: () => void;
  onRevoke: () => void;
  onWebhooks: () => void;
}) {
  const connected = status?.connected ?? false;
  const config = status?.config ?? null;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg border border-border bg-muted">{icon}</span>
          <div>
            <CardTitle className="text-lg font-medium">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </div>
        <Badge variant={connected ? "default" : "outline"} className={cn(connected && "bg-on-track/15 text-on-track")}>
          {connected ? "Connected" : "Not connected"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {!connected ? (
          <div>
            <p className="mb-3 text-sm text-muted-foreground">
              Add a read token to pull {title.toLowerCase()} data.
            </p>
            <Button onClick={onConnect} className="w-full">
              <PlugIcon />
              Connect {title}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {status?.account ? (
              <div className="flex items-center gap-3">
                <Avatar className="size-9">
                  <AvatarFallback>{status.account.login.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">{status.account.login}</p>
                  <p className="text-xs text-muted-foreground">
                    Health: {status.health === "ok" ? "OK" : "Unavailable"}
                  </p>
                </div>
              </div>
            ) : null}
            {config ? (
              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{scopeLabel}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {String(config.teamId ?? config.org ?? "")}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {String(config.projectId ?? config.project ?? "")}
                  </Badge>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Token stored but no scope selected yet.</p>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" onClick={onWebhooks}>
                <CableIcon />
                Configure webhooks
              </Button>
              <Button variant="outline" onClick={onConnect}>
                <PlugIcon />
                Change scope
              </Button>
              <Button variant="destructive" onClick={onRevoke}>
                <TriangleAlertIcon />
                Revoke
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RevokeDialog({
  open,
  provider,
  revoking,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  provider: "github" | "vercel" | "sentry";
  revoking: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const label = provider.charAt(0).toUpperCase() + provider.slice(1);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Revoke {label} connection?</DialogTitle>
          <DialogDescription>
            The stored token is deleted. Projects keep their Blueprint and drift history.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={revoking}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={revoking}>
            {revoking ? <Loader2Icon className="animate-spin" /> : null}
            Revoke
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}