"use client";

import { FileTextIcon, SearchCheckIcon, ShieldAlertIcon } from "lucide-react";
import type { FoundationViolationView } from "@/lib/actions/sync";
import { relativeTime } from "@/lib/utils/relative-time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { projectHref } from "@/lib/utils/project-paths";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Drift: open Foundation breaches, above the hero grid (docs/16 §5). The card
 *  renders the preview it is given; when the project has more open violations
 *  than the preview holds, it says so explicitly and links to the uncapped
 *  Foundation Violations page so a breach is never silently hidden. */
export function FoundationAlertsCard({
  projectId,
  violations,
  totalCount,
}: {
  projectId: string;
  violations: FoundationViolationView[];
  /** Distinct open violations for the project, counted independently of the
   *  commit join. */
  totalCount: number;
}) {
  if (violations.length === 0) return null;

  const hidden = Math.max(0, totalCount - violations.length);
  // The project is in the path, so no workspace or project parameter is needed
  // to keep the link inside this project.
  const allViolationsHref = projectHref(projectId, "drift/foundation-violations");

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg font-medium">
          <ShieldAlertIcon className="size-4 text-destructive" />
          Foundation alerts
        </CardTitle>
        <CardDescription>Non-negotiable constraints that recent commits breached.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border" data-testid="foundation-alerts-list">
          {violations.map((v) => (
            <li key={v.id} className="flex items-start gap-3 py-2.5">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" aria-hidden />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <Tooltip>
                    <TooltipTrigger
                      id={`foundation-rule-${v.id}`}
                      render={<p className="truncate text-sm font-medium">{v.rule}</p>}
                    />
                    <TooltipContent side="top" align="start" className="max-w-sm">
                      {v.rule}
                    </TooltipContent>
                  </Tooltip>
                  <span className="ml-auto shrink-0">
                    <Badge variant="destructive" className="uppercase">
                      {v.verdict ?? "violated"}
                    </Badge>
                    {v.method === "ai" ? (
                      <span className="ml-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        AI
                      </span>
                    ) : null}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{v.summary || `Breached the rule "${v.rule}".`}</p>
                {v.matchedFiles.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    {v.matchedFiles.slice(0, 3).map((file) => (
                      <Tooltip key={file}>
                        <TooltipTrigger
                          render={
                            <span className="inline-flex max-w-48 items-center gap-1 truncate rounded border border-destructive/30 px-1.5 py-0.5 font-mono text-[11px] text-destructive/90">
                              <FileTextIcon className="size-3 shrink-0" />
                              {file}
                            </span>
                          }
                        />
                        <TooltipContent side="bottom" align="start" className="max-w-sm break-all">
                          {file}
                        </TooltipContent>
                      </Tooltip>
                    ))}
                    {v.matchedFiles.length > 3 ? (
                      <span className="text-[11px] text-muted-foreground">
                        +{v.matchedFiles.length - 3} more
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {v.commitSha ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {v.commitSha.slice(0, 7)}
                          {v.commitMessage ? ` — ${v.commitMessage}` : ""}
                        </p>
                      }
                    />
                    <TooltipContent side="top" align="start" className="max-w-sm">
                      {v.commitMessage
                        ? `${v.commitSha.slice(0, 7)} — ${v.commitMessage}`
                        : v.commitSha.slice(0, 7)}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
                {/* The commit above is the newest one still breaching, not the
                    one that introduced the breach, so it is labelled rather
                    than left to read as the breach commit. */}
                {v.firstCommitSha && v.firstCommitSha !== v.commitSha ? (
                  <p className="truncate text-[11px] text-muted-foreground">
                    First breached at {v.firstCommitSha.slice(0, 7)}
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(v.createdAt)}</span>
              {v.commitSha ? (
                <span className="shrink-0">
                  <TraceLauncher
                    projectId={projectId}
                    commitSha={v.commitSha}
                    size="icon-sm"
                    variant="ghost"
                    label={`Inspect commit ${v.commitSha.slice(0, 7)}`}
                  >
                    <SearchCheckIcon />
                  </TraceLauncher>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {hidden > 0
              ? `Showing ${violations.length} of ${totalCount} open violations.`
              : "Independent of the deviation score."}
          </p>
          {hidden > 0 ? (
            <Button
              nativeButton={false}
              render={<a href={allViolationsHref} data-testid="see-all-violations" />}
              size="sm"
              variant="ghost"
            >
              See all violations
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}