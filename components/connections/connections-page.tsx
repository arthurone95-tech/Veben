"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CableIcon, PlugIcon, TriangleAlertIcon, Loader2Icon } from "lucide-react";
import { revokeConnectionAction } from "@/lib/actions/sync";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBanner } from "@/components/shared/status-banner";
import { GitHubMark } from "@/components/shared/github-mark";
import { EmptyState } from "@/components/shared/empty-state";
import { WorkspaceSwitcherInline } from "@/components/projects/workspace-switcher-inline";
import { cn } from "cn";

const GITHUB_SCOPES = ["repo"];

interface ConnectionView {
  connected: boolean;
  provider: string | null;
  account: { login: string; avatarUrl: string | null } | null;
  health: "ok" | "unavailable";
}

export function ConnectionsPage({
  workspaces,
  workspaceId,
  connection,
}: {
  workspaces: { id: string; name: string }[];
  workspaceId: string | null;
  connection: ConnectionView | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [revoking, setRevoking] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);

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

  function changeWorkspace(id: string) {
    setBanner(null);
    router.push(`/connections?ws=${id}`);
    router.refresh();
  }

  async function revoke() {
    if (!workspaceId) return;
    setRevoking(true);
    const result = await revokeConnectionAction(workspaceId);
    if (result.ok) {
      setConfirmOpen(false);
      router.refresh();
    } else {
      setBanner(result.error);
      setConfirmOpen(false);
    }
    setRevoking(false);
  }

  if (!workspaceId) {
    return (
      <EmptyState
        icon={<PlugIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace, then connect a data source like GitHub."
      />
    );
  }

  const connected = connection?.connected ?? false;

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

      {banner ? (
        <StatusBanner tone={banner.startsWith("GitHub connected") ? "success" : "error"}>{banner}</StatusBanner>
      ) : null}
      {connection?.health === "unavailable" && connected ? (
        <StatusBanner tone="warning">
          Unavailable - API rate limit exceeded.
        </StatusBanner>
      ) : null}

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
              {connection?.account ? (
                <div className="flex items-center gap-3">
                  <Avatar className="size-9">
                    {connection.account.avatarUrl ? (
                      <AvatarImage src={connection.account.avatarUrl} alt="GitHub avatar" />
                    ) : null}
                    <AvatarFallback>{connection.account.login.charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="text-sm font-medium">{connection.account.login}</p>
                    <p className="text-xs text-muted-foreground">
                      Health: {connection.health === "ok" ? "OK" : "Unavailable"}
                    </p>
                  </div>
                </div>
              ) : null}
              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Scopes
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {GITHUB_SCOPES.map((s) => (
                    <Badge key={s} variant="outline" className="font-mono text-[11px]">
                      {s}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<a href={`/drift`} />}
                >
                  <CableIcon />
                  Open Drift
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmOpen(true)}
                  disabled={revoking}
                >
                  {revoking ? <Loader2Icon className="animate-spin" /> : <TriangleAlertIcon />}
                  Revoke
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="opacity-60">
          <CardHeader>
            <CardTitle className="text-lg font-medium">Vercel</CardTitle>
            <CardDescription>Deployment snapshots for As-Built. Coming in Phase 2.</CardDescription>
          </CardHeader>
          <CardContent>
            <Badge variant="outline">Phase 2</Badge>
          </CardContent>
        </Card>
        <Card className="opacity-60">
          <CardHeader>
            <CardTitle className="text-lg font-medium">Sentry</CardTitle>
            <CardDescription>Runtime error telemetry for Inspect. Coming in Phase 2.</CardDescription>
          </CardHeader>
          <CardContent>
            <Badge variant="outline">Soon</Badge>
          </CardContent>
        </Card>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke GitHub connection?</DialogTitle>
            <DialogDescription>
              The stored token is deleted. Projects keep their Blueprint and drift history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={revoke} disabled={revoking}>
              {revoking ? <Loader2Icon className="animate-spin" /> : null}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}