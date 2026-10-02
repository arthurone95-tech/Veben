"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BoxesIcon,
  GitCommitIcon,
  RocketIcon,
  BugIcon,
  RefreshCwIcon,
  Loader2Icon,
  ScanSearchIcon,
  Maximize2Icon,
} from "lucide-react";
import {
  captureAsBuiltAction,
  type AsBuiltView,
  type InspectionRow,
} from "@/lib/actions/inspect";
import { relativeTime } from "@/lib/utils/relative-time";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import {
  CommitListItem,
  DeploymentListItem,
  InspectionListItem,
  RuntimeErrorListItem,
  SnapshotListItem,
} from "@/components/as-built/as-built-rows";

/** Default number of rows shown per container; expand opens the full list. */
export const AS_BUILT_LIMITS = {
  snapshots: 8,
  runtimeErrors: 5,
  inspections: 6,
  deployments: 6,
  commits: 10,
} as const;

export function AsBuiltDashboard({
  projects,
  projectId,
  asBuilt,
  inspections,
  hasWorkspace,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  asBuilt: AsBuiltView | null;
  inspections: InspectionRow[];
  hasWorkspace: boolean;
  workspaceId: string | null;
}) {
  const router = useRouter();
  usePersistedProject({ projects, projectId, basePath: "/as-built" });
  const [capturing, setCapturing] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: string } | null>(null);

  const expandHref = (section: string) => {
    const params = new URLSearchParams();
    if (workspaceId) params.set("ws", workspaceId);
    if (projectId) params.set("project", projectId);
    return `/as-built/${section}?${params.toString()}`;
  };

  // Carries `ws` as well as `project`. A project id alone lets the target route
  // fall back to the persisted workspace, which can be a different one, so the
  // link would land on another project's Foundation alerts.
  const driftHref = (() => {
    const params = new URLSearchParams();
    if (workspaceId) params.set("ws", workspaceId);
    if (projectId) params.set("project", projectId);
    return `/drift?${params.toString()}`;
  })();

  async function handleCapture() {
    if (!projectId) return;
    setCapturing(true);
    setBanner(null);
    const result = await captureAsBuiltAction(projectId);
    if (result.ok) {
      const deviationText = result.band ? ` Deviation ${Math.round((result.deviation ?? 0) * 100)}% (${result.band}).` : "";
      const partialText =
        result.partial && result.unavailable?.length
          ? ` Partial capture — ${result.unavailable.join(" and ")} unavailable.`
          : "";
      setBanner({ tone: "success", text: `Captured As-Built (${result.commits ?? 0} commits).${deviationText}${partialText}` });
      router.refresh();
    } else {
      setBanner({ tone: "error", text: result.error ?? "Capture failed." });
    }
    setCapturing(false);
  }

  if (!hasWorkspace) {
    return (
      <EmptyState
        icon={<BoxesIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project to start tracking the As-Built state."
      />
    );
  }
  if (!projectId) {
    return (
      <div className="space-y-6">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">As-Built</h1>
        <ProjectPicker projects={projects} value={null} basePath="/as-built" />
        <EmptyState
          icon={<BoxesIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to see what is actually live, deployed, and running."
        />
      </div>
    );
  }
  if (!asBuilt) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const capture = asBuilt.capture;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">As-Built</h1>
        <div className="flex items-center gap-2">
          <Button onClick={handleCapture} disabled={capturing}>
            {capturing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {capturing ? "Capturing…" : "Capture now"}
          </Button>
          <ProjectPicker projects={projects} value={projectId} basePath="/as-built" />
        </div>
      </div>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}

      {asBuilt.foundationBreaches > 0 ? (
        <StatusBanner tone="error">
          {asBuilt.foundationBreaches} open Foundation breach{asBuilt.foundationBreaches === 1 ? "" : "es"} —{" "}
          <a href={driftHref} className="font-medium underline underline-offset-2">
            see Drift
          </a>
          .
        </StatusBanner>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-lg font-medium">Live production</CardTitle>
            <CardDescription>
              {capture
                ? `Captured ${new Date(capture.at).toLocaleString()} · ${relativeTime(capture.at)}`
                : "No capture yet"}
            </CardDescription>
          </div>
          {capture ? (
            <Badge
              variant={capture.state === "ERROR" ? "destructive" : "outline"}
              className={capture.state === "READY" ? "text-on-track" : capture.state === "ERROR" ? "text-destructive" : ""}
            >
              {capture.deployed ? capture.state.toLowerCase() : "Manual capture"}
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-2.5">
          {!capture ? (
            <>
              <p className="text-sm text-muted-foreground">
                Connect GitHub, Vercel, and Sentry, then capture to see what is live.
              </p>
              <TraceLauncher projectId={projectId} deviationId={null} className="w-full">
                Inspect latest
              </TraceLauncher>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 p-3">
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Commit</span>
                <span className="truncate font-mono text-sm" title={capture.commitSha}>
                  {capture.commitSha.slice(0, 7)}
                </span>
                {capture.deploymentUrl ? (
                  <a href={capture.deploymentUrl} target="_blank" rel="noreferrer" className="ml-auto truncate text-xs underline-offset-2 hover:underline">
                    {capture.deploymentUrl.replace(/^https?:\/\//, "")}
                  </a>
                ) : capture.deployed ? (
                  <span className="ml-auto text-xs text-muted-foreground">Deployed {relativeTime(capture.deployedAt)}</span>
                ) : null}
              </div>
              {capture.deviation !== null && capture.band ? (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Deviation</span>
                  <DeviationBadge band={capture.band} score={capture.deviation} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No deviation computed (Blueprint required).</p>
              )}
              <TraceLauncher projectId={projectId} deviationId={capture.deviationId} className="w-full">
                Inspect causal trace
              </TraceLauncher>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg font-medium">Snapshots</CardTitle>
            <BoxesIcon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {asBuilt.snapshots.length === 0 ? (
              <EmptyState
                icon={<BoxesIcon className="size-5" />}
                title="No deployment yet"
                description="Connect GitHub and capture — each capture records an As-Built snapshot here."
              />
            ) : (
              <div>
                <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="w-2 shrink-0" aria-hidden />
                  <span className="w-16 shrink-0">Commit</span>
                  <span className="min-w-0 flex-1">State</span>
                  <span className="ml-auto">Captured · Deviation</span>
                  <span className="w-8" aria-hidden />
                </div>
                <ol className="divide-y divide-border">
                  {asBuilt.snapshots.slice(0, AS_BUILT_LIMITS.snapshots).map((snapshot) => (
                    <SnapshotListItem key={snapshot.id} snapshot={snapshot} projectId={projectId} />
                  ))}
                </ol>
                <div className="mt-1 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    nativeButton={false}
                    render={<a href={expandHref("snapshots")} />}
                    className="px-2"
                    aria-label="View all snapshots"
                    title="View all snapshots"
                  >
                    <Maximize2Icon className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg font-medium">Runtime errors</CardTitle>
            <BugIcon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {asBuilt.errorGroups.length === 0 ? (
              <EmptyState
                icon={<BugIcon className="size-5" />}
                title="No errors in the selected release"
                description="Connect Sentry to trace runtime behavior per release."
              />
            ) : (
              <div>
              <ul className="divide-y divide-border">
                {asBuilt.errorGroups.slice(0, AS_BUILT_LIMITS.runtimeErrors).map((g) => (
                  <RuntimeErrorListItem key={g.id} error={g} projectId={projectId} />
                ))}
              </ul>
              <div className="mt-1 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<a href={expandHref("runtime-errors")} />}
                  className="px-2"
                  aria-label="View all runtime errors"
                  title="View all runtime errors"
                >
                  <Maximize2Icon className="size-4" />
                </Button>
              </div>
            </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg font-medium">Inspections</CardTitle>
            <ScanSearchIcon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="mb-3">
              <TraceLauncher projectId={projectId} deviationId={capture?.deviationId ?? null} variant="default" className="w-full justify-center">
                Run Inspect on latest deviation
              </TraceLauncher>
            </div>
            {inspections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No inspections yet. Run Inspect when drift crosses the major threshold to trace the causal chain.
              </p>
            ) : (
              <div>
                <ul className="divide-y divide-border">
                  {inspections.slice(0, AS_BUILT_LIMITS.inspections).map((row) => (
                    <InspectionListItem key={row.id} row={row} projectId={projectId} />
                  ))}
                </ul>
                <div className="mt-1 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    nativeButton={false}
                    render={<a href={expandHref("inspections")} />}
                    className="px-2"
                    aria-label="View all inspections"
                    title="View all inspections"
                  >
                    <Maximize2Icon className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg font-medium">Deployments</CardTitle>
            <RocketIcon className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {asBuilt.deployments.length === 0 ? (
              <EmptyState
                icon={<RocketIcon className="size-5" />}
                title="No deployments yet"
                description="Connect Vercel with a project token to track what shipped."
              />
            ) : (
              <div>
                <ul className="divide-y divide-border">
                  {asBuilt.deployments.slice(0, AS_BUILT_LIMITS.deployments).map((d) => (
                    <DeploymentListItem key={d.externalId} deployment={d} />
                  ))}
                </ul>
                <div className="mt-1 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    nativeButton={false}
                    render={<a href={expandHref("deployments")} />}
                    className="px-2"
                    aria-label="View all deployments"
                    title="View all deployments"
                  >
                    <Maximize2Icon className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg font-medium">Recent Commits</CardTitle>
          <GitCommitIcon className="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          {asBuilt.commits.length === 0 ? (
            <EmptyState
              icon={<GitCommitIcon className="size-5" />}
              title="No commits captured"
              description="Connect GitHub to pull the commit history this project was built from."
            />
          ) : (
            <div>
              <ul className="divide-y divide-border">
                {asBuilt.commits.slice(0, AS_BUILT_LIMITS.commits).map((c) => (
                  <CommitListItem key={c.sha} commit={c} />
                ))}
              </ul>
              <div className="mt-1 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<a href={expandHref("recent-commits")} />}
                  className="px-2"
                  aria-label="View all recent commits"
                  title="View all recent commits"
                >
                  <Maximize2Icon className="size-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}