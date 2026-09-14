"use client";

import { ScanSearchIcon } from "lucide-react";
import type { AsBuiltView, InspectionRow } from "@/lib/actions/inspect";
import type { AsBuiltSnapshotRow } from "@/lib/utils/as-built-snapshots";
import { relativeTime } from "@/lib/utils/relative-time";
import { Badge } from "@/components/ui/badge";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { TraceLauncher } from "@/components/inspect/trace-launcher";

export function stateDotClass(state: string): string {
  if (state === "READY") return "bg-on-track";
  if (state === "ERROR") return "bg-destructive";
  return "bg-primary";
}

export function SnapshotListItem({
  snapshot,
  projectId,
}: {
  snapshot: AsBuiltSnapshotRow;
  projectId: string;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
      <span className={`size-2 shrink-0 rounded-full ${stateDotClass(snapshot.state)}`} aria-hidden />
      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground" title={snapshot.commitSha}>
        {snapshot.commitSha.slice(0, 7)}
      </span>
      <Badge
        variant={snapshot.state === "ERROR" ? "destructive" : "outline"}
        className={
          snapshot.state === "READY"
            ? "text-on-track"
            : snapshot.state === "ERROR"
              ? "text-destructive"
              : ""
        }
      >
        {snapshot.deployed ? snapshot.state.toLowerCase() : "manual"}
      </Badge>
      {snapshot.url ? (
        <a
          href={snapshot.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 truncate font-medium underline-offset-2 hover:underline"
        >
          {snapshot.url.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="min-w-0 truncate text-muted-foreground">No deployment linked</span>
      )}
      <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
        {relativeTime(snapshot.capturedAt)}
        {snapshot.deviation !== null && snapshot.band ? (
          <DeviationBadge band={snapshot.band} score={snapshot.deviation} className="px-2 text-[10px]" />
        ) : null}
      </span>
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
    <li className="py-2.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {error.permalink ? (
            <a
              href={error.permalink}
              target="_blank"
              rel="noreferrer"
              className="truncate font-medium underline-offset-2 hover:underline"
            >
              {error.title}
            </a>
          ) : (
            <span className="truncate font-medium">{error.title}</span>
          )}
          <Badge
            variant="outline"
            className={
              error.level === "error"
                ? "text-destructive"
                : error.level === "warning"
                  ? "text-deviation"
                  : ""
            }
          >
            {error.level ?? "error"}
          </Badge>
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
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {error.eventCount} events
        {error.release ? ` · release ${error.release.slice(0, 10)}` : ""}
        {error.lastSeenAt ? ` · last ${new Date(error.lastSeenAt).toLocaleDateString()}` : ""}
      </p>
    </li>
  );
}

export function InspectionListItem({ row, projectId }: { row: InspectionRow; projectId: string }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        className={`size-2 shrink-0 rounded-full ${row.status === "open" ? "bg-deviation" : "bg-on-track"}`}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {row.commitSha ? row.commitSha.slice(0, 7) : "No commit"} · {row.source}
        </p>
        <p className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</p>
      </div>
      <TraceLauncher projectId={projectId} inspectionId={row.id} variant="ghost" size="sm">
        Open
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
    <li className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
      {deployment.url ? (
        <a
          href={deployment.url}
          target="_blank"
          rel="noreferrer"
          className="truncate font-medium underline-offset-2 hover:underline"
        >
          {deployment.url.replace(/^https?:\/\//, "")}
        </a>
      ) : (
        <span className="truncate font-medium">{deployment.externalId.slice(0, 12)}</span>
      )}
      <Badge variant="outline" className="font-mono text-[10px]">
        {deployment.environment}
      </Badge>
      <Badge
        variant="outline"
        className={
          deployment.state === "READY"
            ? "text-on-track"
            : deployment.state === "ERROR"
              ? "text-destructive"
              : ""
        }
      >
        {deployment.state}
      </Badge>
      {deployment.commitSha ? (
        <span className="font-mono text-xs text-muted-foreground">
          {deployment.commitSha.slice(0, 7)}
        </span>
      ) : null}
      {deployment.deployedAt ? (
        <span className="ml-auto text-xs text-muted-foreground">
          {new Date(deployment.deployedAt).toLocaleDateString()}
        </span>
      ) : null}
    </li>
  );
}

export function CommitListItem({ commit }: { commit: AsBuiltView["commits"][number] }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
        {commit.sha.slice(0, 7)}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">{commit.message}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{commit.author}</span>
    </li>
  );
}