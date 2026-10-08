"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { FoundationAlertsCard } from "@/components/drift/foundation-alerts-card";
import { SuggestRevision } from "@/components/drift/suggest-revision";
import { projectHref } from "@/lib/utils/project-paths";
import { cn } from "cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Column template shared by the commit list header and its rows so they align.
 *  Below `md` the rows fall back to a wrapping flex layout. */
const COMMIT_GRID =
  "md:grid md:grid-cols-[6rem_4.5rem_minmax(0,1fr)_9rem_2rem] md:items-center md:gap-3";

const BAND_TEXT: Record<string, string> = {
  aligned: "text-on-track",
  minor: "text-deviation",
  major: "text-destructive",
};

const BAND_DOT: Record<string, string> = {
  aligned: "var(--on-track)",
  minor: "var(--deviation)",
  major: "var(--destructive)",
};

const BAND_LABELS: Record<string, string> = {
  aligned: "Aligned",
  minor: "Minor drift",
  major: "Major drift",
};

export function DriftDashboard({
  projectId,
  drift,
}: {
  projectId: string | null;
  drift: DriftView | null;
}) {
  const router = useRouter();
  const [syncing, setSyncing] = React.useState(false);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: string } | null>(null);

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

  if (!projectId) {
    return (
      <div className="space-y-6">
        <header className="space-y-1">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
          <p className="text-sm text-muted-foreground">
            How far the implementation has moved from the Blueprint.
          </p>
        </header>
        <EmptyState
          icon={<ActivityIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to see how far implementation has drifted from the Blueprint."
        />
      </div>
    );
  }

  if (!drift) {
    return (
      <div className="space-y-6" aria-busy="true" data-testid="drift-loading">
        <header className="space-y-1">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
          <p className="text-sm text-muted-foreground">
            How far the implementation has moved from the Blueprint.
          </p>
        </header>
        <div className="space-y-6" aria-hidden="true">
          <div className="grid gap-6 lg:grid-cols-3">
            <Skeleton className="h-56 w-full rounded-xl lg:col-span-1" />
            <Skeleton className="h-56 w-full rounded-xl lg:col-span-2" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const percent = drift.latestScore === null ? null : Math.round(drift.latestScore * 100);
  const chartData = drift.history.map((h) => ({
    label: new Date(h.at).toLocaleDateString(),
    score: Math.round(h.score * 100),
  }));

  const commitsEmpty = drift.commits.length === 0 && drift.latestScore === null;

  const states: React.ReactNode[] = [];
  if (drift.blueprintVersion === null) {
    states.push(
      <EmptyState
        key="bp"
        icon={<TrendingUpIcon className="size-6" />}
        title="Lock the Blueprint first"
        description="Drift is measured against the True North. Lock a Blueprint to enable sync."
        action={<Button nativeButton={false} render={<a href={projectHref(projectId, "blueprint")} />}>Open Blueprint</Button>}
      />,
    );
  }
  if (commitsEmpty) {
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
      {/* Page header: the page's one primary action lives here. When the
          empty state below already offers Sync, the header button is hidden
          so it is never shown twice. */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Drift</h1>
          <p className="text-sm text-muted-foreground">
            How far the implementation has moved from the Blueprint.
          </p>
        </div>
        {drift.githubConnected && !commitsEmpty ? (
          <Button onClick={handleSync} disabled={syncing || drift.blueprintVersion === null}>
            {syncing ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {syncing ? "Syncing…" : "Sync now"}
          </Button>
        ) : null}
      </header>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}
      {states.length > 0 && !drift.latestScore ? <div className="space-y-4">{states}</div> : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base font-semibold">Deviation score</CardTitle>
              <CardDescription>
                {drift.blueprintVersion === null
                  ? "No Blueprint locked"
                  : `Measured against Blueprint v${drift.blueprintVersion}`}
              </CardDescription>
            </div>
            {/* The band lives here, on its own, so the score is never repeated. */}
            {drift.latestScore !== null && drift.band ? (
              <Badge
                variant="outline"
                className={cn("shrink-0 gap-1.5", BAND_TEXT[drift.band] ?? "")}
                data-testid="deviation-band"
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  aria-hidden
                  style={{ backgroundColor: BAND_DOT[drift.band] ?? "var(--muted-foreground)" }}
                />
                {BAND_LABELS[drift.band] ?? "Not scored"}
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-4">
            {drift.latestScore === null || !drift.band ? (
              <p className="text-sm text-muted-foreground">
                No score yet. Sync this project to measure drift.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="font-sans text-4xl font-semibold tracking-tight tabular-nums text-foreground">
                  {percent}%
                </p>
                <p className="text-sm text-muted-foreground">
                  {drift.thresholdExceeded
                    ? "Major drift threshold crossed — inspect required."
                    : "Below the major drift threshold."}
                </p>
              </div>
            )}
            {drift.latestDeviationId || (drift.thresholdExceeded && drift.blueprintContent) ? (
              <div className="flex flex-wrap gap-2">
                {drift.latestDeviationId ? (
                  <TraceLauncher
                    projectId={projectId}
                    deviationId={drift.latestDeviationId}
                    className={cn("flex-1", drift.thresholdExceeded && "border-deviation/40 text-deviation")}
                  >
                    {drift.thresholdExceeded ? "Inspect major drift" : "Inspect deviation"}
                  </TraceLauncher>
                ) : null}
                {drift.thresholdExceeded && drift.blueprintContent ? (
                  <SuggestRevision projectId={projectId} className="flex-1" />
                ) : null}
              </div>
            ) : null}
            {drift.deviationMethod === "lexical" ? (
              <p className="text-xs text-muted-foreground">Comparisons use basic lexical fallback.</p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Trend</CardTitle>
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

      <FoundationAlertsCard
        projectId={projectId}
        violations={drift.violations}
        totalCount={drift.violationsTotal}
      />

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold">Recent commits</CardTitle>
            {drift.commits.length > 0 ? (
              <CardDescription>{drift.commits.length} latest</CardDescription>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {drift.commits.length === 0 ? (
            <p className="text-sm text-muted-foreground">No commits synced yet.</p>
          ) : (
            <CommitList rows={drift.commits} projectId={projectId} />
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
}: {
  rows: CommitRow[];
  projectId: string;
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
          `${projectHref(projectId, "inspect")}?inspection=${encodeURIComponent(result.inspection.id)}`,
        );
      }
    } finally {
      setOpening(null);
    }
  }

  return (
    <div>
      <div
        className={`-mx-2 hidden border-b border-border px-2 pb-2 text-xs font-medium text-muted-foreground ${COMMIT_GRID}`}
        aria-hidden
      >
        <span>State</span>
        <span>Commit</span>
        <span>Message</span>
        <span>Author</span>
        <span />
      </div>
      <ul className="divide-y divide-border">
        {rows.map((c) => {
          const band = c.band;
          const inspectable = band !== "aligned" && band !== "none";
          const busyRow = opening === c.sha || (opening !== null && opening !== c.sha);
          return (
            <li
              key={c.sha ?? c.message}
              className={`-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md px-2 py-3 text-sm transition-colors hover:bg-muted/40 ${COMMIT_GRID}`}
            >
              {/* The state is written out, not carried by colour alone. */}
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  className="size-2 shrink-0 rounded-full"
                  aria-hidden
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
                {BAND_LABELS[band] ?? "Not scored"}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{c.sha.slice(0, 7)}</span>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="min-w-0 flex-1 basis-40 truncate md:basis-auto">{c.message}</span>
                  }
                />
                <TooltipContent side="top" align="start" className="max-w-sm">
                  {c.message}
                </TooltipContent>
              </Tooltip>
              <span className="truncate text-xs text-muted-foreground">{c.author}</span>
              <span className="ml-auto flex md:ml-0 md:justify-end">
                {inspectable ? (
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
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}