import Link from "next/link";
import { ChevronRightIcon, FolderIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { relativeTime } from "@/lib/utils/relative-time";
import type { DeviationBand } from "@/lib/utils/deviation-band";

/**
 * A headline figure.
 *
 * `href` is deliberately optional and mostly absent: a tile is only a link when
 * it has one honest destination. "Blueprints locked" and "Open Foundation
 * breaches" have none - no page filters by either - so they report and stop.
 * A tile that looks actionable but leads somewhere unfiltered teaches the user
 * that the number does not mean what it says.
 */
function StatTile({
  label,
  href,
  testId,
  footnote,
  children,
}: {
  label: string;
  href?: string;
  testId?: string;
  /** The second number a figure needs, kept to one short line. */
  footnote?: string;
  children: React.ReactNode;
}) {
  const body = (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center gap-1.5">
          {label}
          {href ? (
            <ChevronRightIcon className="size-3.5 opacity-60" aria-hidden />
          ) : null}
        </CardDescription>
        <CardTitle className="text-2xl font-semibold" data-testid={testId}>
          {children}
        </CardTitle>
        {footnote ? (
          <CardDescription className="text-xs">{footnote}</CardDescription>
        ) : null}
      </CardHeader>
    </Card>
  );

  if (!href) return body;

  return (
    <Link
      href={href}
      className="rounded-xl transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={label}
    >
      {body}
    </Link>
  );
}

export interface WorkspaceOverviewData {
  workspaceName: string;
  items: {
    id: string;
    name: string;
    blueprintVersion: number | null;
    isLocked: boolean;
    latestScore: number | null;
    latestBand: DeviationBand | null;
    latestAt: string | null;
    openViolations: number;
  }[];
  totals: {
    projectCount: number;
    lockedBlueprintCount: number;
    openViolationCount: number;
    worstBand: DeviationBand | null;
    /**
     * The project the worst band came from, so the tile can lead to *that*
     * project's Drift rather than to an unfiltered list. Null when no project has
     * a band yet, and the tile is then not a link.
     */
    worstProjectId: string | null;
    worstProjectName: string | null;
    lastCapturedAt: string | null;
  };
}

/**
 * The Blueprint split, in one short line.
 *
 * Both halves are needed: the locked count alone reads as "everything is fine"
 * when half the workspace has no intent written down yet, and the unlocked count
 * alone reads as a to-do list when the workspace is fully specified.
 */
function blueprintFootnote(totals: WorkspaceOverviewData["totals"]): string {
  const unlocked = totals.projectCount - totals.lockedBlueprintCount;
  const lockedLabel =
    totals.lockedBlueprintCount === 1 ? "1 locked" : `${totals.lockedBlueprintCount} locked`;
  const unlockedLabel =
    unlocked === 1 ? "1 not locked" : `${unlocked} not locked`;
  return `${lockedLabel} · ${unlockedLabel}`;
}

/**
 * The workspace landing page.
 *
 * Workspace-level by design: it answers "how is my work overall doing" across
 * every project, so it deliberately does not present itself as one project's
 * dashboard. Each row links straight into that project's own overview, where the
 * project becomes the context.
 */
export function WorkspaceOverview({ data }: { data: WorkspaceOverviewData }) {
  if (data.items.length === 0) {
    return (
      <EmptyState
        icon={<FolderIcon className="size-6" />}
        title="No projects yet"
        description="Create your first project to start measuring drift against the Blueprint."
        action={
          <Button nativeButton={false} render={<Link href="/projects" />}>Create a project</Button>
        }
      />
    );
  }

  const { totals } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.workspaceName} &middot; every project in this workspace
        </p>
      </div>

      {/*
        Projects leads, because everything else on this page is a statement about
        projects and the reader's next move is almost always "which one?". It is
        one card rather than a list: the per-project detail is the Projects page's
        job, and rendering the same rows here made the landing page and the
        directory two versions of one table.
      */}
      <Link
        href="/projects"
        className="block rounded-xl transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="projects-card"
      >
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderIcon className="size-5 text-muted-foreground" />
              Projects
              <Badge variant="secondary" className="tabular-nums">
                {totals.projectCount}
              </Badge>
            </CardTitle>
            <CardDescription>
              {totals.projectCount === 1
                ? "1 project in this workspace"
                : `${totals.projectCount} projects in this workspace`}
              {" · "}
              {totals.lastCapturedAt
                ? `last capture ${relativeTime(totals.lastCapturedAt)}`
                : "nothing captured yet"}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-1.5 text-sm text-muted-foreground">
            Open the project list
            <ChevronRightIcon className="size-4" />
          </CardContent>
        </Card>
      </Link>

      {/*
        Blueprints and Foundation breaches report and stop: no page filters by
        either, so linking them somewhere unfiltered would make the number look
        like a filter it is not. Worst drift is the exception - it belongs to one
        specific project, and that project's Drift is exactly what the reader who
        clicks it wants to see. The project switcher in the page's own header
        takes them anywhere else from there.
      */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatTile
          label="Blueprints"
          testId="project-count"
          footnote={blueprintFootnote(totals)}
        >
          {totals.lockedBlueprintCount}
        </StatTile>
        <StatTile label="Open Foundation breaches" testId="open-violation-count">
          {totals.openViolationCount}
        </StatTile>
        <StatTile
          label="Worst current drift"
          href={totals.worstProjectId ? `/projects/${totals.worstProjectId}/drift` : undefined}
          footnote={totals.worstProjectName ?? undefined}
        >
          {totals.worstBand ? (
            <DeviationBadge band={totals.worstBand} />
          ) : (
            <span className="text-base font-medium text-muted-foreground">No data yet</span>
          )}
        </StatTile>
      </div>
    </div>
  );
}