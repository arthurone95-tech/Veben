import Link from "next/link";
import { AlertTriangleIcon, FolderIcon, LockIcon, RefreshCwIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { relativeTime } from "@/lib/utils/relative-time";
import { projectHref } from "@/lib/utils/project-paths";
import type { DeviationBand } from "@/lib/utils/deviation-band";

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
    lastCapturedAt: string | null;
  };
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Projects</CardDescription>
            <CardTitle className="text-2xl font-semibold" data-testid="project-count">
              {totals.projectCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Blueprints locked</CardDescription>
            <CardTitle className="text-2xl font-semibold">{totals.lockedBlueprintCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open Foundation breaches</CardDescription>
            <CardTitle className="text-2xl font-semibold" data-testid="open-violation-count">
              {totals.openViolationCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Worst current drift</CardDescription>
            <CardTitle className="text-2xl font-semibold">
              {totals.worstBand ? (
                <DeviationBadge band={totals.worstBand} />
              ) : (
                <span className="text-base font-medium text-muted-foreground">No data yet</span>
              )}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Projects</CardTitle>
          <CardDescription>
            {totals.lastCapturedAt
              ? `Last capture ${relativeTime(totals.lastCapturedAt)}.`
              : "Nothing captured yet."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border" data-testid="overview-projects">
            {data.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={projectHref(item.id)}
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {item.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {item.isLocked ? (
                      <Badge variant="outline" className="gap-1">
                        <LockIcon className="size-3" />
                        Blueprint v{item.blueprintVersion} locked
                      </Badge>
                    ) : (
                      <Badge variant="outline">No Blueprint locked</Badge>
                    )}
                    {item.openViolations > 0 ? (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangleIcon className="size-3" />
                        {item.openViolations} open
                      </Badge>
                    ) : null}
                    <span className="inline-flex items-center gap-1">
                      <RefreshCwIcon className="size-3" />
                      {item.latestAt ? `captured ${relativeTime(item.latestAt)}` : "Never captured"}
                    </span>
                  </div>
                </div>
                {item.latestBand ? (
                  <DeviationBadge band={item.latestBand} />
                ) : (
                  <span className="text-xs text-muted-foreground">No drift data</span>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}