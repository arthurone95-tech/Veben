"use client";

import { EyeIcon, ShieldAlertIcon } from "lucide-react";
import * as React from "react";
import type { FoundationViolationView } from "@/lib/actions/sync";
import { relativeTime } from "@/lib/utils/relative-time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FoundationInspectDialog } from "@/components/inspect/foundation-inspect-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { projectHref } from "@/lib/utils/project-paths";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Most violations the Drift card lists. Everything beyond this lives on the
 *  full Foundation violations page, which the card always links to. */
export const FOUNDATION_ALERTS_PREVIEW_LIMIT = 4;

/** Most file names listed in the files tooltip before it says "and N more". */
const FILE_TOOLTIP_LIMIT = 10;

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
  // One dialog instance, pointed at whichever row was opened. Per-row dialogs
  // would mount one closed dialog per alert and remount the whole card on click.
  const [inspecting, setInspecting] = React.useState<string | null>(null);
  const inspected = violations.find((v) => v.id === inspecting) ?? null;

  if (violations.length === 0) return null;

  const shown = violations.slice(0, FOUNDATION_ALERTS_PREVIEW_LIMIT);
  // The server's total is authoritative; never report fewer than were handed in.
  const total = Math.max(totalCount, violations.length);
  const hidden = Math.max(0, total - shown.length);
  // The project is in the path, so no workspace or project parameter is needed
  // to keep the link inside this project.
  const allViolationsHref = projectHref(projectId, "drift/foundation-violations");

  return (
    <>
      <Card className="border-l-2 border-l-destructive">
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldAlertIcon className="size-4 text-destructive" aria-hidden />
            Foundation alerts
            <Badge variant="destructive" className="tabular-nums">
              {total}
            </Badge>
          </CardTitle>
          <CardDescription>Non-negotiable constraints that recent commits breached.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border" data-testid="foundation-alerts-list">
          {shown.map((v) => (
            <li key={v.id} className="flex items-start gap-3 py-3">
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
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="destructive" className="capitalize">
                      {v.verdict ?? "violated"}
                    </Badge>
                    {v.method === "ai" ? (
                      <span className="text-[11px] font-medium text-muted-foreground">AI</span>
                    ) : null}
                  </span>
                </div>
                <p className="line-clamp-2 text-sm text-muted-foreground">
                  {v.summary || `Breached the rule "${v.rule}".`}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {v.commitSha ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="max-w-64 truncate">
                            <span className="font-mono">{v.commitSha.slice(0, 7)}</span>
                            {v.commitMessage ? ` ${v.commitMessage}` : ""}
                          </span>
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
                    <span>
                      First breached at <span className="font-mono">{v.firstCommitSha.slice(0, 7)}</span>
                    </span>
                  ) : null}
                  {v.matchedFiles.length > 0 ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span
                            tabIndex={0}
                            className="cursor-default underline decoration-dotted underline-offset-4"
                          >
                            {v.matchedFiles.length} {v.matchedFiles.length === 1 ? "file" : "files"}
                          </span>
                        }
                      />
                      <TooltipContent side="bottom" align="start" className="max-w-sm">
                        <ul className="space-y-0.5 font-mono text-[11px] break-all">
                          {v.matchedFiles.slice(0, FILE_TOOLTIP_LIMIT).map((file) => (
                            <li key={file}>{file}</li>
                          ))}
                          {v.matchedFiles.length > FILE_TOOLTIP_LIMIT ? (
                            <li className="font-sans">
                              and {v.matchedFiles.length - FILE_TOOLTIP_LIMIT} more
                            </li>
                          ) : null}
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>
              </div>
              <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">
                {relativeTime(v.createdAt)}
              </span>
              <span className="w-8 shrink-0">
                {/*
                  An eye, not a checkmark. The old icon read as a completed state
                  rather than a control you can open, and this is the one
                  affordance on the row that leads anywhere. Labelled as an
                  action, with a tooltip and a focus ring so it is reachable and
                  visible from the keyboard.
                */}
                <button
                  type="button"
                  onClick={() => setInspecting(v.id)}
                  aria-label={`Inspect Foundation violation: ${v.rule}`}
                  title="Inspect this Foundation violation"
                  data-testid={`inspect-violation-${v.id}`}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
                >
                  <EyeIcon className="size-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-3">
          <p className="text-xs text-muted-foreground">
            {hidden > 0
              ? `Showing ${shown.length} of ${total} open violations.`
              : "Independent of the deviation score."}
          </p>
          {/* Always present, even for a single violation: the full page also
              holds the closed history, so the way into it never depends on how
              many alerts happen to be open. The border and text use the
              foreground token so the button stays clearly visible in both
              light and dark mode. */}
          <Button
            nativeButton={false}
            render={<a href={allViolationsHref} data-testid="see-all-violations" />}
            variant="outline"
            className="w-full border-foreground/25 bg-muted/60 font-medium text-foreground hover:bg-muted"
          >
            {hidden > 0 ? `View all ${total} violations` : "View all violations"}
          </Button>
        </div>
      </CardContent>
    </Card>

    {inspected ? (
      <FoundationInspectDialog
        violationId={inspected.id}
        projectId={projectId}
        rule={inspected.rule}
        open
        onOpenChange={(next) => {
          if (!next) setInspecting(null);
        }}
      />
    ) : null}
    </>
  );
}