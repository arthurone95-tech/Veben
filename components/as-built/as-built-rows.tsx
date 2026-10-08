"use client";

import { ScanSearchIcon } from "lucide-react";
import type { AsBuiltView } from "@/lib/actions/inspect";
import type { AsBuiltSnapshotRow } from "@/lib/utils/as-built-snapshots";
import { relativeTime } from "@/lib/utils/relative-time";
import { Badge } from "@/components/ui/badge";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { TraceLauncher } from "@/components/inspect/trace-launcher";

/**
 * Shared column templates. The dashboard renders its table headers with the
 * same constants so header cells and row cells always line up. Below `md` the
 * rows fall back to a wrapping flex layout and the headers are hidden.
 */
export const SNAPSHOT_GRID =
  "md:grid md:grid-cols-[6rem_4.5rem_minmax(0,1fr)_5.5rem_5rem_2rem] md:items-center md:gap-3";
export const DEPLOYMENT_GRID =
  "md:grid md:grid-cols-[minmax(0,1fr)_6rem_6rem_4.5rem_5.5rem] md:items-center md:gap-3";

const ROW_BASE =
  "-mx-2 rounded-md px-2 py-3 text-sm transition-colors hover:bg-muted/40";

export function stateDotClass(state: string): string {
  if (state === "READY") return "bg-on-track";
  if (state === "ERROR") return "bg-destructive";
  return "bg-primary";
}

/** One state indicator (dot + label) used everywhere a state is shown. */
export function StateBadge({ state, label }: { state: string; label: string }) {
  return (
    <Badge
      variant={state === "ERROR" ? "destructive" : "outline"}
      className={`gap-1.5 capitalize ${
        state === "READY" ? "text-on-track" : state === "ERROR" ? "text-destructive" : ""
      }`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${stateDotClass(state)}`} aria-hidden />
      {label}
    </Badge>
  );
}

export function SnapshotListItem({
  snapshot,
  projectId,
}: {
  snapshot: AsBuiltSnapshotRow;
  projectId: string;
}) {
  return (
    <li className={`${ROW_BASE} flex flex-wrap items-center gap-x-3 gap-y-1.5 ${SNAPSHOT_GRID}`}>
      <div>
        <StateBadge
          state={snapshot.state}
          label={snapshot.deployed ? snapshot.state.toLowerCase() : "manual"}
        />
      </div>
      <span className="font-mono text-xs text-muted-foreground" title={snapshot.commitSha}>
        {snapshot.commitSha.slice(0, 7)}
      </span>
      {snapshot.url ? (
        <a
          href={snapshot.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 basis-40 truncate font-medium underline-offset-2 hover:underline md:basis-auto"
        >
          {snapshot.url.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="min-w-0 flex-1 basis-40 truncate text-muted-foreground md:basis-auto">
          No deployment linked
        </span>
      )}
      <span className="text-xs text-muted-foreground md:text-right">
        {relativeTime(snapshot.capturedAt)}
      </span>
      <div className="flex md:justify-end">
        {snapshot.deviation !== null && snapshot.band ? (
          <DeviationBadge band={snapshot.band} score={snapshot.deviation} className="px-2 text-[10px]" />
        ) : (
          <span className="text-xs text-muted-foreground" aria-label="No deviation computed">
            –
          </span>
        )}
      </div>
      <div className="ml-auto flex md:ml-0 md:justify-end">
        {snapshot.deviationId ? (
          <TraceLauncher
            projectId={projectId}
            deviationId={snapshot.deviationId}
            size="icon-sm"
            variant="ghost"
            label={`Inspect snapshot ${snapshot.commitSha.slice(0, 7)}`}
          >
            <ScanSearchIcon />
          </TraceLauncher>
        ) : null}
      </div>
    </li>
  );
}

export function RuntimeErrorListItem({
  error,
  projectId,
}: {
  error: AsBuiltView["errorGroups"][number];
  projectId: string;
}) {
  return (
    <li className={`${ROW_BASE} flex items-start justify-between gap-3`}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 items-center gap-2">
          {error.permalink ? (
            <a
              href={error.permalink}
              target="_blank"
              rel="noreferrer"
              title={error.title}
              className="truncate font-medium underline-offset-2 hover:underline"
            >
              {error.title}
            </a>
          ) : (
            <span className="truncate font-medium" title={error.title}>
              {error.title}
            </span>
          )}
          <Badge
            variant="outline"
            className={`shrink-0 capitalize ${
              error.level === "error"
                ? "text-destructive"
                : error.level === "warning"
                  ? "text-deviation"
                  : ""
            }`}
          >
            {error.level ?? "error"}
          </Badge>
        </div>
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span>
            {error.eventCount} {error.eventCount === 1 ? "event" : "events"}
          </span>
          {error.release ? <span>Release {error.release.slice(0, 10)}</span> : null}
          {error.lastSeenAt ? (
            <span>Last seen {new Date(error.lastSeenAt).toLocaleDateString()}</span>
          ) : null}
        </p>
      </div>
      <TraceLauncher
        projectId={projectId}
        commitSha={error.release ?? null}
        size="icon-sm"
        variant="ghost"
        label={`Inspect ${error.title}`}
      >
        <ScanSearchIcon />
      </TraceLauncher>
    </li>
  );
}

export function DeploymentListItem({
  deployment,
}: {
  deployment: AsBuiltView["deployments"][number];
}) {
  return (
    <li className={`${ROW_BASE} flex flex-wrap items-center gap-x-3 gap-y-1.5 ${DEPLOYMENT_GRID}`}>
      {deployment.url ? (
        <a
          href={deployment.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 basis-40 truncate font-medium underline-offset-2 hover:underline md:basis-auto"
        >
          {deployment.url.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="min-w-0 flex-1 basis-40 truncate font-medium md:basis-auto">
          {deployment.externalId.slice(0, 12)}
        </span>
      )}
      <div>
        <Badge variant="outline" className="font-mono text-[10px]">
          {deployment.environment}
        </Badge>
      </div>
      <div>
        <StateBadge state={deployment.state} label={deployment.state.toLowerCase()} />
      </div>
      <span className="font-mono text-xs text-muted-foreground">
        {deployment.commitSha ? deployment.commitSha.slice(0, 7) : "–"}
      </span>
      <span className="ml-auto text-xs text-muted-foreground md:ml-0 md:text-right">
        {deployment.deployedAt ? new Date(deployment.deployedAt).toLocaleDateString() : "–"}
      </span>
    </li>
  );
}