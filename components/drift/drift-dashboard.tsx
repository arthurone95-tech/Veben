"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ActivityIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  GitCommitIcon,
  RefreshCwIcon,
  Loader2Icon,
  SearchCheckIcon,
  TrendingUpIcon,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { syncProjectAction, type CommitRow, type DriftView } from "@/lib/actions/sync";
import { createInspectionAction } from "@/lib/actions/inspect";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { FoundationAlertsCard } from "@/components/drift/foundation-alerts-card";
import { SuggestRevision } from "@/components/drift/suggest-revision";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function DriftDashboard({
  projects,
  projectId,
  drift,
  hasWorkspace,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  drift: DriftView | null;
  hasWorkspace: boolean;
  workspaceId: string | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  usePersistedProject({ projects, projectId, basePath: "/drift" });
  const [syncing, setSyncing] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: string } | null>(null);

  // A client-side project switch updates the URL before the new server payload
  // arrives. Rendering `drift` during that window showed the previous project's
  // Foundation alerts (and every other project-scoped number) under the newly
  // selected project, which persisted until a manual refresh. When the URL
  // already points somewhere else, the payload we hold is stale by definition,
  // so hold a loading state instead of showing it.
  const urlProjectId = searchParams.get("project");
  const switchingProject =
    Boolean(projectId) && urlProjectId !== null && urlProjectId !== projectId;
  // Keep the header coherent with the URL while the payload is in flight.
  const displayedProjectId = switchingProject ? urlProjectId : projectId;

  // Keep a banner from being attributed to a project it does not belong to.
  const projectIdRef = React.useRef(projectId);
  React.useEffect(() => {
    projectIdRef.current = projectId;
    setBanner(null);
  }, [projectId]);

  // Page-level scroll shortcuts for the long commit list (docs/14): an arrow
  // appears only while the user is scrolling in that direction, and clears at
  // the very top / bottom so it never lingers when it cannot help further.
  const [scrollHint, setScrollHint] = React.useState<"up" | "down" | null>(null);
  const lastYRef = React.useRef(0);
  React.useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      if (y <= 0 || y >= maxY - 1) {
        setScrollHint(null);
      } else if (y !== lastYRef.current) {
        setScrollHint(y > lastYRef.current ? "down" : "up");
      }
      lastYRef.current = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function handleSync() {
    if (!projectId) return;
    const target = projectId;
    setSyncing(true);
    setBanner(null);
    const result = await syncProjectAction(target);
    // The user may have switched projects while the sync was in flight; its
    // outcome belongs to `target`, not to whatever is selected now.
    if (projectIdRef.current !== target) {
      setSyncing(false);
      return;
    }
    if (result.ok) {
      setBanner({
        tone: "success",
        text: `Synced ${result.commits} commits. Deviation ${Math.round(result.deviation * 100)}% (${result.band}).`,
      });
      router.refresh();
    } else {
      setBanner({ tone: "error", text: result.error });
    }
    setSyncing(false);
  }

  if (!hasWorkspace) {
    return (
      <EmptyState
        icon={<ActivityIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project to start tracking drift."
      />
    );
  }
  if (!projectId) {
    return (
      <div className="space-y-6">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
        <ProjectPicker projects={projects} value={null} basePath="/drift" />
        <EmptyState
          icon={<ActivityIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to see how far implementation has drifted from the Blueprint."
        />
      </div>
    );
  }

  if (switchingProject || !drift) {
    return (
      <div className="space-y-6" aria-busy={switchingProject} data-testid="drift-loading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
          <ProjectPicker projects={projects} value={displayedProjectId} basePath="/drift" />
        </div>
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  const percent = drift.latestScore === null ? null : Math.round(drift.latestScore * 100);
  const chartData = drift.history.map((h) => ({
    label: new Date(h.at).toLocaleDateString(),
    score: Math.round(h.score * 100),
  }));

  const states: React.ReactNode[] = [];
  if (drift.blueprintVersion === null) {
    states.push(
      <EmptyState
        key="bp"
        icon={<TrendingUpIcon className="size-6" />}
        title="Lock the Blueprint first"
        description="Drift is measured against the True North. Lock a Blueprint to enable sync."
        action={<Button nativeButton={false} render={<a href={`/blueprint?project=${projectId}`} />}>Open Blueprint</Button>}
      />,
    );
  }
  if (drift.commits.length === 0 && drift.latestScore === null) {
    states.push(
      <EmptyState
        key="commits"
        icon={<GitCommitIcon className="size-6" />}
        title={drift.githubConnected ? "No data yet" : "Connect GitHub"}
        description={
          drift.githubConnected
            ? "GitHub is connected. Sync this project to pull its commit history."
            : "Connect GitHub and sync this project to pull its commit history."
        }
        action={
          drift.githubConnected ? (
            <Button onClick={handleSync} disabled={syncing || drift.blueprintVersion === null}>
              {syncing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
              {syncing ? "Syncing…" : "Sync now"}
            </Button>
          ) : (
            <Button nativeButton={false} render={<a href="/connections" />}>
              Connect GitHub
            </Button>
          )
        }
      />,
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
        <ProjectPicker projects={projects} value={displayedProjectId} basePath="/drift" />
      </div>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}
      {states.length > 0 && !drift.latestScore ? <div className="space-y-4">{states}</div> : null}

      <FoundationAlertsCard
        projectId={projectId}
        violations={drift.violations}
        totalCount={drift.violationsTotal}
        workspaceId={workspaceId}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-lg font-medium">Deviation Score</CardTitle>
            <CardDescription>Blueprint v{drift.blueprintVersion ?? "—"} as reference</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {drift.latestScore === null || !drift.band ? (
              <div className="flex items-center gap-3">
                <Skeleton className="h-12 w-32" />
              </div>
            ) : (
              <>
                <p className="font-sans text-3xl font-semibold tracking-tight">{percent}%</p>
                <DeviationBadge band={drift.band} score={drift.latestScore} />
                <p className="text-sm text-muted-foreground">
                  {drift.thresholdExceeded
                    ? "Major drift threshold crossed — inspect required."
                    : "Below the major drift threshold."}
                </p>
              </>
            )}
            {drift.githubConnected ? (
              <Button
                onClick={handleSync}
                disabled={syncing || drift.blueprintVersion === null}
                className="w-full"
              >
                {syncing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
                {syncing ? "Syncing…" : "Sync now"}
              </Button>
            ) : null}
            {drift.latestDeviationId ? (
              <TraceLauncher
                projectId={projectId}
                deviationId={drift.latestDeviationId}
                className={cn(drift.thresholdExceeded && "border-deviation/40 text-deviation")}
              >
                {drift.thresholdExceeded ? "Inspect major drift" : "Inspect deviation"}
              </TraceLauncher>
            ) : null}
            {drift.thresholdExceeded && drift.blueprintContent ? (
              <SuggestRevision projectId={projectId} />
            ) : null}
            {drift.deviationMethod === "lexical" ? (
              <p className="text-xs text-muted-foreground">Comparisons use basic lexical fallback.</p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg font-medium">Trend</CardTitle>
            <CardDescription>Deviation over recent syncs</CardDescription>
          </CardHeader>
          <CardContent>
            {chartData.length < 2 ? (
              <EmptyState
                icon={<TrendingUpIcon className="size-6" />}
                title="Not enough history"
                description="Sync two or more times to render the deviation trend."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="devGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-deviation)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--color-deviation)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="var(--muted-foreground)" />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 12 }}
                      stroke="var(--muted-foreground)"
                      width={36}
                    />
                    <ChartTooltip
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                      formatter={(value) => [`${value ?? 0}%`, "Deviation"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="var(--color-deviation)"
                      fill="url(#devGrad)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg font-medium">Recent Commits</CardTitle>
          <span className="text-sm text-muted-foreground">{drift.commits.length} latest</span>
        </CardHeader>
        <CardContent>
          {drift.commits.length === 0 ? (
            <p className="text-sm text-muted-foreground">No commits synced yet.</p>
          ) : (
            <CommitList rows={drift.commits} projectId={projectId} workspaceId={workspaceId} />
          )}
        </CardContent>
      </Card>

      {scrollHint === "up" ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll to top"
          className="fixed right-5 bottom-5 z-40 inline-flex size-10 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-md transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowUpIcon className="size-4" />
        </button>
      ) : scrollHint === "down" ? (
        <button
          type="button"
          onClick={() =>
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })
          }
          aria-label="Scroll to bottom"
          className="fixed right-5 bottom-5 z-40 inline-flex size-10 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-md transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDownIcon className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function CommitList({
  rows,
  projectId,
  workspaceId,
}: {
  rows: CommitRow[];
  projectId: string;
  workspaceId: string | null;
}) {
  const router = useRouter();
  const [opening, setOpening] = React.useState<string | null>(null);

  async function openInspect(sha: string) {
    if (!projectId || opening) return;
    setOpening(sha);
    try {
      const result = await createInspectionAction(projectId, null, sha);
      if (result.ok) {
        router.push(
          `/drift/inspect?${workspaceId ? `ws=${encodeURIComponent(workspaceId)}&` : ""}project=${encodeURIComponent(projectId)}&inspection=${encodeURIComponent(result.inspection.id)}`,
        );
      }
    } finally {
      setOpening(null);
    }
  }

  return (
    <ul className="divide-y divide-border">
      {rows.map((c) => {
        const band = c.band;
        const inspectable = band !== "aligned" && band !== "none";
        const busyRow = opening === c.sha || (opening !== null && opening !== c.sha);
        return (
          <li key={c.sha ?? c.message} className="flex items-center gap-3 py-2.5">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{
                backgroundColor:
                  band === "aligned"
                    ? "var(--on-track)"
                    : band === "minor"
                      ? "var(--deviation)"
                      : band === "major"
                        ? "var(--destructive)"
                        : "var(--muted-foreground)",
              }}
            />
            <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
              {c.sha.slice(0, 7)}
            </span>
            <Tooltip>
              <TooltipTrigger
                render={<span className="min-w-0 flex-1 truncate text-sm">{c.message}</span>}
              />
              <TooltipContent side="top" align="start" className="max-w-sm">
                {c.message}
              </TooltipContent>
            </Tooltip>
            <span className="shrink-0 text-xs text-muted-foreground">{c.author}</span>
            {inspectable ? (
              <span className="shrink-0">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => openInspect(c.sha)}
                  disabled={busyRow}
                  aria-label={`Inspect commit ${c.sha.slice(0, 7)}`}
                  title={`Inspect commit ${c.sha.slice(0, 7)}`}
                >
                  {opening === c.sha ? <Loader2Icon className="animate-spin" /> : <SearchCheckIcon />}
                </Button>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}