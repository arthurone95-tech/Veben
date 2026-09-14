"use client";

import { FileTextIcon, SearchCheckIcon, ShieldAlertIcon } from "lucide-react";
import type { FoundationViolationView } from "@/lib/actions/sync";
import { relativeTime } from "@/lib/utils/relative-time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Drift: open Foundation breaches, above the hero grid (docs/16 §5). */
export function FoundationAlertsCard({
  projectId,
  violations,
}: {
  projectId: string;
  violations: FoundationViolationView[];
}) {
  if (violations.length === 0) return null;

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg font-medium">
          <ShieldAlertIcon className="size-4 text-destructive" />
          Foundation alerts
        </CardTitle>
        <CardDescription>Non-negotiable constraints that the latest commits breached.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {violations.map((v) => (
            <li key={v.id} className="flex items-start gap-3 py-2.5">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" aria-hidden />
              <div className="min-w-0 flex-1 space-y-0.5">
                <Tooltip>
                  <TooltipTrigger render={<p className="truncate text-sm font-medium">{v.rule}</p>} />
                  <TooltipContent side="top" align="start" className="max-w-sm">
                    {v.rule}
                  </TooltipContent>
                </Tooltip>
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
                {v.matchKind === "path" ? (
                  <p className="flex items-center gap-1 truncate font-mono text-xs text-destructive/80">
                    <FileTextIcon className="size-3 shrink-0" />
                    {v.matched}
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(v.createdAt)}</span>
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
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Independent of the deviation score.</p>
      </CardContent>
    </Card>
  );
}