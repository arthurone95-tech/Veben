"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BoxesIcon,
  RocketIcon,
  BugIcon,
  RefreshCwIcon,
  Loader2Icon,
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
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { projectHref } from "@/lib/utils/project-paths";
import {
  DEPLOYMENT_GRID,
  DeploymentListItem,
  RuntimeErrorListItem,
  SNAPSHOT_GRID,
  SnapshotListItem,
  StateBadge,
} from "@/components/as-built/as-built-rows";

/** Default number of rows shown per container; "View all" opens the full list. */
export const AS_BUILT_LIMITS = {
  snapshots: 8,
  runtimeErrors: 5,
  deployments: 6,
} as const;

const SOURCE_OPTIONS = [
  { value: "production", label: "Production" },
  { value: "inspection", label: "Ref capture" },
] as const;

/** Consistent card shell for the three list sections. */
function SectionCard({
  title,
  icon,
  total,
  shown,
  href,
  viewAllLabel,
  className,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  total: number;
  shown: number;
  href: string;
  viewAllLabel: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <span className="text-muted-foreground" aria-hidden>
              {icon}
            </span>
            {title}
          </CardTitle>
          {total > 0 ? (
            <CardDescription>
              {total > shown ? `Showing ${shown} of ${total}` : `${total} in total`}
            </CardDescription>
          ) : null}
        </div>
        {total > shown ? (
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<a href={href} />}
            aria-label={viewAllLabel}
          >
            View all
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex min-h-6 items-center text-sm font-medium">{children}</dd>
    </div>
  );
}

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
        <header className="space-y-1">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">As-Built</h1>
          <p className="text-sm text-muted-foreground">
            What is actually live, deployed and running.
          </p>
        </header>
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
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  const capture = asBuilt.capture;
  const isRef = asBuilt.source === "inspection";

  return (
    <div className="space-y-6">
      {/* Page header */}
      <header className="space-y-1">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">As-Built</h1>
        <p className="text-sm text-muted-foreground">
          What is actually live, deployed and running for this project.
        </p>
      </header>

      {/* Capture controls: the source choice and the action that uses it live together */}
      <section
        aria-label="Capture"
        className="rounded-xl border border-border bg-card p-4"
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">Capture source</span>
              <div
                className="inline-flex rounded-lg bg-muted p-0.5"
                role="group"
                aria-label="Capture source"
              >
                {SOURCE_OPTIONS.map((option) => {
                  const active = sourceMode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setSourceMode(option.value)}
                      aria-pressed={active}
                      className={`rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {sourceMode === "inspection" ? (
                <Select value={selectedRef} onValueChange={(v) => setSelectedRef(v ?? "")}>
                  <SelectTrigger
                    className="w-full sm:w-60"
                    aria-label="Select a branch or ref"
                    disabled={branchesStatus === "loading"}
                  >
                    <SelectValue
                      placeholder={branchesStatus === "loading" ? "Loading branches…" : "Select a branch"}
                    />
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
              ) : null}
            </div>
            {sourceMode === "inspection" && branchesStatus === "error" ? (
              <p role="alert" className="text-sm text-destructive">
                {branchesError}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {sourceMode === "inspection"
                  ? "Analyses one branch for this request only. It never changes production."
                  : "Canonical production state, captured from the repository default branch."}
              </p>
            )}
          </div>
          <Button onClick={handleCapture} disabled={capturing} className="shrink-0">
            {capturing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {capturing ? "Capturing…" : "Capture now"}
          </Button>
        </div>
      </section>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}

      {asBuilt.foundationBreaches > 0 ? (
        <StatusBanner tone="error">
          {isRef ? (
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

      {/* Current state */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-lg font-semibold">
              {isRef ? `Ref capture: ${asBuilt.inspectionRef}` : "Live production"}
            </CardTitle>
            <CardDescription>
              {capture
                ? isRef
                  ? "Analysis of this branch only. Production is unchanged."
                  : "The latest captured state of production."
                : isRef
                  ? "No capture yet for this ref"
                  : "No capture yet"}
            </CardDescription>
          </div>
          {capture ? (
            <div className="flex items-center gap-3">
              <StateBadge
                state={capture.state}
                label={capture.deployed ? capture.state.toLowerCase() : "Manual capture"}
              />
              <TraceLauncher projectId={projectId} deviationId={capture.deviationId}>
                Inspect causal trace
              </TraceLauncher>
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {!capture ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-prose text-sm text-muted-foreground">
                Connect GitHub, Vercel, and Sentry, then capture to see what is live.
              </p>
              <TraceLauncher projectId={projectId} deviationId={null}>
                Inspect latest
              </TraceLauncher>
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-4">
              <Stat label="Commit">
                <span className="truncate font-mono" title={capture.commitSha}>
                  {capture.commitSha.slice(0, 7)}
                </span>
              </Stat>
              <Stat label="Deployment">
                {capture.deploymentUrl ? (
                  <a
                    href={capture.deploymentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate underline-offset-2 hover:underline"
                  >
                    {capture.deploymentUrl.replace(/^https?:\/\//, "")}
                  </a>
                ) : capture.deployed ? (
                  <span>Deployed {relativeTime(capture.deployedAt)}</span>
                ) : (
                  <span className="font-normal text-muted-foreground">Not linked</span>
                )}
              </Stat>
              <Stat label="Deviation">
                {capture.deviation !== null && capture.band ? (
                  <DeviationBadge band={capture.band} score={capture.deviation} />
                ) : (
                  <span className="font-normal text-muted-foreground" title="A Blueprint is required to compute deviation">
                    Needs a Blueprint
                  </span>
                )}
              </Stat>
              <Stat label="Captured">
                <span title={new Date(capture.at).toLocaleString()}>{relativeTime(capture.at)}</span>
              </Stat>
            </dl>
          )}
        </CardContent>
      </Card>

      {/* Lists */}
      <div className="grid gap-6 xl:grid-cols-3">
        <SectionCard
          title="Snapshots"
          icon={<BoxesIcon className="size-4" />}
          total={asBuilt.snapshots.length}
          shown={Math.min(asBuilt.snapshots.length, AS_BUILT_LIMITS.snapshots)}
          href={expandHref("snapshots")}
          viewAllLabel="View all snapshots"
          className="xl:col-span-2"
        >
          {asBuilt.snapshots.length === 0 ? (
            <EmptyState
              icon={<BoxesIcon className="size-5" />}
              title="No deployment yet"
              description="Connect GitHub and capture — each capture records an As-Built snapshot here."
            />
          ) : (
            <div>
              <div
                className={`-mx-2 hidden border-b border-border px-2 pb-2 text-xs font-medium text-muted-foreground ${SNAPSHOT_GRID}`}
                aria-hidden
              >
                <span>State</span>
                <span>Commit</span>
                <span>Deployment</span>
                <span className="text-right">Captured</span>
                <span className="text-right">Deviation</span>
                <span />
              </div>
              <ol className="divide-y divide-border">
                {asBuilt.snapshots.slice(0, AS_BUILT_LIMITS.snapshots).map((snapshot) => (
                  <SnapshotListItem key={snapshot.id} snapshot={snapshot} projectId={projectId} />
                ))}
              </ol>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Runtime errors"
          icon={<BugIcon className="size-4" />}
          total={asBuilt.errorGroups.length}
          shown={Math.min(asBuilt.errorGroups.length, AS_BUILT_LIMITS.runtimeErrors)}
          href={expandHref("runtime-errors")}
          viewAllLabel="View all runtime errors"
        >
          {asBuilt.errorGroups.length === 0 ? (
            <EmptyState
              icon={<BugIcon className="size-5" />}
              title="No errors in the selected release"
              description="Connect Sentry to trace runtime behavior per release."
            />
          ) : (
            <ul className="divide-y divide-border">
              {asBuilt.errorGroups.slice(0, AS_BUILT_LIMITS.runtimeErrors).map((g) => (
                <RuntimeErrorListItem key={g.id} error={g} projectId={projectId} />
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Deployments"
        icon={<RocketIcon className="size-4" />}
        total={asBuilt.deployments.length}
        shown={Math.min(asBuilt.deployments.length, AS_BUILT_LIMITS.deployments)}
        href={expandHref("deployments")}
        viewAllLabel="View all deployments"
      >
        {asBuilt.deployments.length === 0 ? (
          <EmptyState
            icon={<RocketIcon className="size-5" />}
            title="No deployments yet"
            description="Connect Vercel with a project token to track what shipped."
          />
        ) : (
          <div>
            <div
              className={`-mx-2 hidden border-b border-border px-2 pb-2 text-xs font-medium text-muted-foreground ${DEPLOYMENT_GRID}`}
              aria-hidden
            >
              <span>Deployment</span>
              <span>Environment</span>
              <span>State</span>
              <span>Commit</span>
              <span className="text-right">Deployed</span>
            </div>
            <ul className="divide-y divide-border">
              {asBuilt.deployments.slice(0, AS_BUILT_LIMITS.deployments).map((d) => (
                <DeploymentListItem key={d.externalId} deployment={d} />
              ))}
            </ul>
          </div>
        )}
      </SectionCard>
    </div>
  );
}