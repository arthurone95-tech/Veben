import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { relativeTime } from "@/lib/utils/relative-time";

export interface ProjectOverviewData {
  id: string;
  name: string;
  repoUrl: string | null;
  blueprintVersion: number | null;
  isLocked: boolean;
  latestScore: number | null;
  latestBand: "on-track" | "minor" | "major" | null;
  latestAt: string | null;
  lastCapturedAt: string | null;
  hasOpenViolations: boolean;
}

/**
 * Headline state for one project.
 *
 * The point is to answer "what is the state of this project" without making the
 * user pick a section first, which is what selecting a project row used to
 * require. Every figure is read from stored data; a project that has never been
 * captured says so instead of showing a clean result.
 *
 * Deliberately no list of links to the sections. The sidebar already lists them,
 * directly alongside this page, and repeating the same five entries here meant the
 * same navigation appeared twice on one screen.
 */
export function ProjectOverview({ overview }: { overview: ProjectOverviewData }) {
  const neverCaptured = overview.lastCapturedAt === null;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">{overview.name}</h1>
        <p className="text-sm text-muted-foreground">
          {overview.repoUrl ? (
            <a
              href={overview.repoUrl}
              className="underline underline-offset-4 hover:text-foreground"
              rel="noreferrer noopener"
              target="_blank"
            >
              {overview.repoUrl}
            </a>
          ) : (
            "No repository connected yet."
          )}
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Latest Drift</CardDescription>
            <CardTitle className="text-lg">
              {overview.latestBand && overview.latestScore !== null ? (
                <DeviationBadge band={overview.latestBand} score={overview.latestScore} />
              ) : (
                <span className="text-base font-normal text-muted-foreground">No data yet</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {overview.latestAt ? `Measured ${relativeTime(overview.latestAt)}.` : "Run a capture to measure Drift."}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Blueprint</CardDescription>
            <CardTitle className="text-lg">
              {overview.blueprintVersion !== null ? (
                <span className="flex items-center gap-2">
                  v{overview.blueprintVersion}
                  <Badge variant={overview.isLocked ? "default" : "outline"}>
                    {overview.isLocked ? "locked" : "unlocked"}
                  </Badge>
                </span>
              ) : (
                <span className="text-base font-normal text-muted-foreground">Not locked</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {overview.blueprintVersion !== null
              ? "The intent this project is measured against."
              : "Write the True North intent to start measuring."}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Foundation</CardDescription>
            <CardTitle className="text-lg">
              {overview.hasOpenViolations ? (
                <Badge variant="destructive">Open breach</Badge>
              ) : (
                <span className="text-base font-normal text-muted-foreground">No open breach</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {overview.hasOpenViolations
              ? "A non-negotiable rule is currently breached."
              : "No rule is currently recorded as breached."}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Last capture</CardDescription>
            <CardTitle className="text-lg">
              <span className="text-base font-normal">
                {overview.lastCapturedAt ? relativeTime(overview.lastCapturedAt) : "Never"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {neverCaptured
              ? "As-Built has no recorded capture for this project."
              : "As-Built reads from the most recent capture."}
          </CardContent>
        </Card>
      </div>

      {neverCaptured ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Nothing captured yet</CardTitle>
            <CardDescription>
              This project has never been captured, so Drift, As-Built and Inspect have no data to show.
              Connect the repository in Connections and run a capture from As-Built.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      </div>
  );
}