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
} from "lucide-react";
import {
  captureAsBuiltAction,
  type AsBuiltView,
  type InspectionRow,
} from "@/lib/actions/inspect";
import type { AsBuiltSnapshotRow } from "@/lib/utils/as-built-snapshots";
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

function stateDotClass(state: string): string {
  if (state === "READY") return "bg-on-track";
  if (state === "ERROR") return "bg-destructive";
  return "bg-primary";
}

function SnapshotRow({ snapshot, projectId }: { snapshot: AsBuiltSnapshotRow; projectId: string }) {
  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
      <span className={`size-2 shrink-0 rounded-full ${stateDotClass(snapshot.state)}`} aria-hidden />
      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground" title={snapshot.commitSha}>
        {snapshot.commitSha.slice(0, 7)}
      </span>
      <Badge
        variant={snapshot.state === "ERROR" ? "destructive" : "outline"}
        className={snapshot.state === "READY" ? "text-on-track" : snapshot.state === "ERROR" ? "text-destructive" : ""}
      >
        {snapshot.deployed ? snapshot.state.toLowerCase() : "manual"}
      </Badge>
      {snapshot.url ? (
        <a href={snapshot.url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-medium underline-offset-2 hover:underline">
          {snapshot.url.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="min-w-0 truncate text-muted-foreground">No deployment linked</span>
      )}
      <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
        {relativeTime(snapshot.capturedAt)}
        {snapshot.deviation !== null && snapshot.band ? (
          <DeviationBadge band={snapshot.band} score={snapshot.deviation} className="px-2 text-[10px]" />
        ) : null}
      </span>
      {snapshot.deviationId ? (
        <TraceLauncher
          projectId={projectId}
          deviationId={snapshot.deviationId}
          size="icon-sm"
          variant="ghost"
          label={`Inspect snapshot ${snapshot.commitSha.slice(0, 7)}`}
        >
          <ScanSearchIcon />
        </TraceLauncher>
      ) : null}
    </li>
  );
}

export function AsBuiltDashboard({
  projects,
  projectId,
  asBuilt,
  inspections,
  hasWorkspace,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  asBuilt: AsBuiltView | null;
  inspections: InspectionRow[];
  hasWorkspace: boolean;
}) {
  const router = useRouter();
  usePersistedProject({ projects, projectId, basePath: "/as-built" });
  const [capturing, setCapturing] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: string } | null>(null);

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
          {asBuilt.foundationBreaches} Foundation breach{asBuilt.foundationBreaches === 1 ? "" : "es"} in
          the latest commit —{" "}
          <a href={`/drift?project=${projectId}`} className="font-medium underline underline-offset-2">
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
                  {asBuilt.snapshots.map((snapshot) => (
                    <SnapshotRow key={snapshot.id} snapshot={snapshot} projectId={projectId} />
                  ))}
                </ol>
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
              <ul className="divide-y divide-border">
                {asBuilt.errorGroups.map((g) => (
                  <li key={g.id} className="py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {g.permalink ? (
                          <a href={g.permalink} target="_blank" rel="noreferrer" className="truncate font-medium underline-offset-2 hover:underline">
                            {g.title}
                          </a>
                        ) : (
                          <span className="truncate font-medium">{g.title}</span>
                        )}
                        <Badge
                          variant="outline"
                          className={
                            g.level === "error"
                              ? "text-destructive"
                              : g.level === "warning"
                                ? "text-deviation"
                                : ""
                          }
                        >
                          {g.level ?? "error"}
                        </Badge>
                      </div>
                      <TraceLauncher
                        projectId={projectId}
                        commitSha={g.release ?? null}
                        size="icon-sm"
                        variant="ghost"
                        label={`Inspect ${g.title}`}
                      >
                        <ScanSearchIcon />
                      </TraceLauncher>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {g.eventCount} events
                      {g.release ? ` · release ${g.release.slice(0, 10)}` : ""}
                      {g.lastSeenAt ? ` · last ${new Date(g.lastSeenAt).toLocaleDateString()}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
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
              <ul className="divide-y divide-border">
                {inspections.map((row) => (
                  <li key={row.id} className="flex items-center gap-3 py-2.5">
                    <span
                      className={`size-2 shrink-0 rounded-full ${row.status === "open" ? "bg-deviation" : "bg-on-track"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {row.commitSha ? row.commitSha.slice(0, 7) : "No commit"} · {row.source}
                      </p>
                      <p className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</p>
                    </div>
                    <TraceLauncher projectId={projectId} inspectionId={row.id} variant="ghost" size="sm">
                      Open
                    </TraceLauncher>
                  </li>
                ))}
              </ul>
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
              <ul className="divide-y divide-border">
                {asBuilt.deployments.map((d) => (
                  <li key={d.externalId} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                    {d.url ? (
                      <a href={d.url} target="_blank" rel="noreferrer" className="truncate font-medium underline-offset-2 hover:underline">
                        {d.url.replace(/^https?:\/\//, "")}
                      </a>
                    ) : (
                      <span className="truncate font-medium">{d.externalId.slice(0, 12)}</span>
                    )}
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {d.environment}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        d.state === "READY"
                          ? "text-on-track"
                          : d.state === "ERROR"
                            ? "text-destructive"
                            : ""
                      }
                    >
                      {d.state}
                    </Badge>
                    {d.commitSha ? <span className="font-mono text-xs text-muted-foreground">{d.commitSha.slice(0, 7)}</span> : null}
                    {d.deployedAt ? <span className="ml-auto text-xs text-muted-foreground">{new Date(d.deployedAt).toLocaleDateString()}</span> : null}
                  </li>
                ))}
              </ul>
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
            <ul className="divide-y divide-border">
              {asBuilt.commits.map((c) => (
                <li key={c.sha} className="flex items-center gap-3 py-2.5">
                  <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{c.sha.slice(0, 7)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{c.message}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{c.author}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}