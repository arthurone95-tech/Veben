"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BoxesIcon,
  RocketIcon,
  BugIcon,
  RefreshCwIcon,
  Loader2Icon,
  Maximize2Icon,
} from "lucide-react";
import {
  captureAsBuiltAction,
  listProjectBranchesAction,
  type AsBuiltView,
} from "@/lib/actions/inspect";
import { relativeTime } from "@/lib/utils/relative-time";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { projectHref } from "@/lib/utils/project-paths";
import {
  DeploymentListItem,
  RuntimeErrorListItem,
  SnapshotListItem,
} from "@/components/as-built/as-built-rows";

/** Default number of rows shown per container; expand opens the full list. */
export const AS_BUILT_LIMITS = {
  snapshots: 8,
  runtimeErrors: 5,
  deployments: 6,
} as const;

export function AsBuiltDashboard({
  projectId,
  asBuilt,
}: {
  projectId: string | null;
  asBuilt: AsBuiltView | null;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [capturing, setCapturing] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: string } | null>(null);
  // The capture source is an explicit, request-scoped choice (docs/14 #105).
  // Production is canonical; Ref Capture analyses exactly one selected branch
  // and never becomes the project's production state.
  const [sourceMode, setSourceMode] = React.useState<"production" | "inspection">(
    asBuilt?.source === "inspection" ? "inspection" : "production",
  );
  const [selectedRef, setSelectedRef] = React.useState(asBuilt?.inspectionRef ?? "");
  // Ref Capture options are the connected repository's actual branches, loaded
  // on demand from a server action (credentials never reach the browser).
  const [branches, setBranches] = React.useState<string[]>([]);
  const [branchesStatus, setBranchesStatus] = React.useState<"idle" | "loading" | "ready" | "error">("idle");
  const [branchesError, setBranchesError] = React.useState<string | null>(null);
  // Which project the loaded branch list belongs to; null until a load completes.
  const [branchesProject, setBranchesProject] = React.useState<string | null>(null);

  // Keep the selector in step with the source the server actually rendered
  // (after a capture navigates, or when the user switches project).
  React.useEffect(() => {
    setSourceMode(asBuilt?.source === "inspection" ? "inspection" : "production");
    setSelectedRef(asBuilt?.inspectionRef ?? "");
  }, [asBuilt?.source, asBuilt?.inspectionRef]);

  // Branch options belong to one project; a project switch starts a fresh load.
  React.useEffect(() => {
    setBranches([]);
    setBranchesStatus("idle");
    setBranchesError(null);
    setBranchesProject(null);
  }, [projectId]);

  React.useEffect(() => {
    if (sourceMode !== "inspection" || !projectId || branchesProject === projectId) return;
    let cancelled = false;
    setBranchesStatus("loading");
    setBranchesError(null);
    listProjectBranchesAction(projectId)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setBranches(result.branches);
          setBranchesStatus("ready");
        } else {
          setBranchesError(result.error);
          setBranchesStatus("error");
        }
        setBranchesProject(projectId);
      })
      .catch(() => {
        if (cancelled) return;
        setBranchesError("The branch list could not be read.");
        setBranchesStatus("error");
        setBranchesProject(projectId);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceMode, projectId, branchesProject]);

  // The already-captured ref may not be in the repository's branch list (for
  // example a tag or a ref captured earlier), so it is kept selectable.
  const refOptions =
    selectedRef && !branches.includes(selectedRef) ? [selectedRef, ...branches] : branches;

  // The project is in the URL, so every sub-section link carries it structurally
  // rather than through a query parameter that could drift out of step.
  const expandHref = (section: string) => projectHref(projectId ?? "", `as-built/${section}`);
  const driftHref = projectId ? projectHref(projectId, "drift") : "/projects";

  async function handleCapture() {
    if (!projectId) return;
    const ref = sourceMode === "inspection" ? selectedRef.trim() : "";
    if (sourceMode === "inspection" && !ref) {
      setBanner({ tone: "error", text: "Select a branch or ref before capturing." });
      return;
    }
    setCapturing(true);
    setBanner(null);
    const result = await captureAsBuiltAction(projectId, { inspectionRef: ref || null });
    if (result.ok) {
      const deviationText = result.band ? ` Deviation ${Math.round((result.deviation ?? 0) * 100)}% (${result.band}).` : "";
      const partialText =
        result.partial && result.unavailable?.length
          ? ` Partial capture — ${result.unavailable.join(" and ")} unavailable.`
          : "";
      const sourceText = result.source === "inspection" ? `Ref capture from ${result.inspectionRef}. ` : "";
      const breachCount = result.foundation?.violations ?? 0;
      const breachText =
        result.foundation?.ok === false
          ? " Foundation scan did not complete."
          : breachCount > 0
            ? ` ${breachCount} Foundation breach${breachCount === 1 ? "" : "es"} on this ref.`
            : "";
      setBanner({
        tone: "success",
        text: `${sourceText}Captured As-Built (${result.commits ?? 0} commits).${deviationText}${breachText}${partialText}`,
      });
      // Reflect the captured source in the URL so the panel renders the matching
      // view (production vs the ref that was just captured). The project is in
      // the path, so only the ref selection travels as a query parameter.
      const params = new URLSearchParams();
      if (result.source === "inspection" && result.inspectionRef) params.set("inspectionRef", result.inspectionRef);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
      router.refresh();
    } else {
      setBanner({ tone: "error", text: result.error ?? "Capture failed." });
    }
    setCapturing(false);
  }

  if (!projectId) {
    return (
      <div className="space-y-6">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">As-Built</h1>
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
        </div>
      </div>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Capture source</span>
        <div className="flex overflow-hidden rounded-md border border-border" role="group" aria-label="Capture source">
          <button
            type="button"
            onClick={() => setSourceMode("production")}
            aria-pressed={sourceMode === "production"}
            className={`px-2.5 py-1 text-xs font-medium transition-colors ${
              sourceMode === "production"
                ? "bg-foreground text-background"
                : "bg-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Production / Default
          </button>
          <button
            type="button"
            onClick={() => setSourceMode("inspection")}
            aria-pressed={sourceMode === "inspection"}
            className={`border-l border-border px-2.5 py-1 text-xs font-medium transition-colors ${
              sourceMode === "inspection"
                ? "bg-foreground text-background"
                : "bg-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Ref Capture
          </button>
        </div>
        {sourceMode === "inspection" ? (
          <>
            <Select value={selectedRef} onValueChange={(v) => setSelectedRef(v ?? "")}>
              <SelectTrigger
                className="w-56"
                aria-label="Select a branch or ref"
                disabled={branchesStatus === "loading"}
              >
                <SelectValue placeholder={branchesStatus === "loading" ? "Loading branches…" : "Select a branch"} />
              </SelectTrigger>
              <SelectContent>
                {refOptions.length === 0 ? (
                  <SelectItem value="__none" disabled>
                    No branches available
                  </SelectItem>
                ) : (
                  refOptions.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {branchesStatus === "error" ? (
              <span className="text-xs text-destructive">{branchesError}</span>
            ) : (
              <span className="text-xs text-muted-foreground">Request-scoped analysis — never changes production.</span>
            )}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            Canonical production state. Capture uses the repository default branch.
          </span>
        )}
      </div>

      {asBuilt.foundationBreaches > 0 ? (
        <StatusBanner tone="error">
          {asBuilt.source === "inspection" ? (
            <>
              {asBuilt.foundationBreaches} Foundation breach{asBuilt.foundationBreaches === 1 ? "" : "es"} on this
              ref. Ref capture results are request-scoped and do not affect production Foundation.
            </>
          ) : (
            <>
              {asBuilt.foundationBreaches} open Foundation breach{asBuilt.foundationBreaches === 1 ? "" : "es"} —{" "}
              <a href={driftHref} className="font-medium underline underline-offset-2">
                see Drift
              </a>
              .
            </>
          )}
        </StatusBanner>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-lg font-medium">
              {asBuilt.source === "inspection" ? `Ref capture · ${asBuilt.inspectionRef}` : "Live production"}
            </CardTitle>
            <CardDescription>
              {capture
                ? `Captured ${new Date(capture.at).toLocaleString()} · ${relativeTime(capture.at)}`
                : asBuilt.source === "inspection"
                  ? "No capture yet for this ref"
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
  );
}