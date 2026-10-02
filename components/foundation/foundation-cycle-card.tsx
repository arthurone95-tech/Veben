"use client";

import * as React from "react";
import { CirclePauseIcon, FileTextIcon, ShieldCheckIcon, UserCheckIcon, XCircleIcon } from "lucide-react";
import type {
  FoundationResolutionView,
  FoundationViolationListRow,
  FoundationViolationResolutionKind,
} from "@/lib/actions/foundation";
import { relativeTime } from "@/lib/utils/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FoundationLifecycle } from "@/components/foundation/foundation-lifecycle";
import { FoundationResolutionDialog } from "@/components/foundation/foundation-resolution-dialog";

/**
 * How each stored status is labelled.
 *
 * The stored vocabulary is wider than "open or not": `satisfied` is the older
 * detection-path closure, which carries no proof, and `superseded` means the rule
 * was deleted. Each is named for what it is rather than folded into "resolved",
 * because only `resolved` rows carry resolution proof and a reader must be able
 * to tell a proofless closure from a verified one.
 */
const STATUS_PRESENTATION: Record<string, { label: string; badge: "destructive" | "outline" | "secondary" }> = {
  open: { label: "Open", badge: "destructive" },
  resolved: { label: "Resolved", badge: "outline" },
  superseded: { label: "Superseded", badge: "secondary" },
  satisfied: { label: "Closed, no proof", badge: "secondary" },
};

/** Commits are shown short; the full sha is available in the Inspect view. */
function shortSha(sha: string | null): string | null {
  return sha ? sha.slice(0, 7) : null;
}

function PathChips({ paths, tone }: { paths: string[]; tone: string }) {
  if (paths.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {paths.map((path) => (
        <span
          key={path}
          className={`inline-flex max-w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 font-mono text-[11px] ${tone}`}
        >
          <FileTextIcon className="size-3 shrink-0" />
          {path}
        </span>
      ))}
    </div>
  );
}

/**
 * The automatic proof, as the action projected it.
 *
 * Every field is optional because absence is the point: a human resolution has
 * no proof block at all, so reaching this component means the repository was
 * walked and this is what was established.
 */
function AutomaticProof({ resolution }: { resolution: FoundationResolutionView }) {
  const proof = resolution.automaticProof;
  return (
    <div className="space-y-1.5" data-testid="resolution-automatic">
      <p className="flex items-center gap-1.5 text-sm font-medium text-on-track">
        <ShieldCheckIcon className="size-3.5 shrink-0" />
        Verified against the repository&apos;s current state
      </p>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {proof?.verifiedCommit ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Verified commit</dt>
            <dd className="truncate font-mono">{shortSha(proof.verifiedCommit)}</dd>
          </div>
        ) : null}
        {proof?.verifiedTree ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Verified tree</dt>
            <dd className="truncate font-mono">{shortSha(proof.verifiedTree)}</dd>
          </div>
        ) : null}
        {proof?.mode ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Mode</dt>
            <dd className="truncate">{proof.mode}</dd>
          </div>
        ) : null}
        {proof?.ancestry ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Relation to detection</dt>
            <dd className="truncate">{proof.ancestry}</dd>
          </div>
        ) : null}
        {typeof proof?.pathsExamined === "number" ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Paths examined</dt>
            <dd className="truncate">{proof.pathsExamined}</dd>
          </div>
        ) : null}
        {typeof proof?.contentReads === "number" ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Files read</dt>
            <dd className="truncate">{proof.contentReads}</dd>
          </div>
        ) : null}
      </dl>
      {proof?.pathsSample && proof.pathsSample.length > 0 ? (
        <PathChips paths={proof.pathsSample} tone="border-on-track/30 bg-on-track-soft text-on-track" />
      ) : null}
      {proof?.note ? <p className="text-xs text-muted-foreground">{proof.note}</p> : null}
    </div>
  );
}

/** A person's decision. Never styled or worded as a verification. */
function HumanResolution({ resolution }: { resolution: FoundationResolutionView }) {
  const dismissed = resolution.method === "human_dismissed";
  return (
    <div className="space-y-1.5" data-testid={dismissed ? "resolution-dismissed" : "resolution-human"}>
      <p
        className={`flex items-center gap-1.5 text-sm font-medium ${dismissed ? "text-deviation" : "text-foreground"}`}
      >
        {dismissed ? <XCircleIcon className="size-3.5 shrink-0" /> : <UserCheckIcon className="size-3.5 shrink-0" />}
        {dismissed ? "Dismissed as a false positive" : "Decided by a person"}
      </p>
      {/* Mandatory and unconditional: this row carries no verification columns,
          so the absence has to be stated rather than left to be inferred. */}
      <p className="text-xs text-muted-foreground" data-testid="no-machine-verification">
        No repository state was examined. Veben recorded a person&apos;s decision and did not verify the tree.
      </p>
      {resolution.note ? (
        <div>
          <p className="text-xs text-muted-foreground">Reason given</p>
          <p className="text-sm break-words">{resolution.note}</p>
        </div>
      ) : null}
      {resolution.humanProof?.resolvedBy ? (
        <p className="text-xs text-muted-foreground">
          Recorded by {resolution.humanProof.resolvedBy}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One breach cycle: what the scan found, and - only when it exists - how and by
 * whom it was closed.
 *
 * The two blocks are kept apart on purpose. A resolution never edits a detection
 * column, so presenting them in one undifferentiated list would imply a person
 * re-established the breach they were closing. Detection is always shown;
 * resolution is shown only when the row actually carries one.
 */
export function FoundationCycleCard({
  cycle,
  projectId,
  showActions = false,
}: {
  cycle: FoundationViolationListRow;
  projectId: string;
  /** Resolution controls. Only the open list may offer them. */
  showActions?: boolean;
}) {
  const [decision, setDecision] = React.useState<FoundationViolationResolutionKind | null>(null);
  const status = STATUS_PRESENTATION[cycle.status] ?? {
    label: cycle.status,
    badge: "secondary" as const,
  };
  const actionable = showActions && cycle.status === "open";
  const detection = cycle.detection;
  const firstSha = shortSha(detection.firstCommitSha);
  const latestSha = shortSha(detection.latestCommitSha);
  const boundary = cycle.status === "open" ? "border-destructive/30" : "border-border";

  return (
    <Card className={boundary} data-testid={`foundation-cycle-${cycle.status}`}>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base font-medium">
          <span className="min-w-0 break-words">{cycle.rule}</span>
          <span className="flex shrink-0 items-center gap-2">
            {cycle.cycle > 1 ? (
              <Badge variant="secondary" className="text-[11px]" data-testid="cycle-badge">
                Cycle {cycle.cycle}
              </Badge>
            ) : null}
            <Badge variant={status.badge} className={cycle.status === "open" ? "uppercase" : undefined}>
              {status.label}
            </Badge>
          </span>
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* --- Detection: what the scan found. Never edited by a resolution. --- */}
        <section className="space-y-1.5" aria-label="Detection" data-testid="detection-block">
          {detection.summary ? (
            <p className="text-sm text-muted-foreground">{detection.summary}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Breached the rule &quot;{cycle.rule}&quot;.</p>
          )}

          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {detection.method ? (
              <span className="uppercase tracking-wide">{detection.method}</span>
            ) : null}
            {detection.verdict ? <span>Verdict: {detection.verdict}</span> : null}
            {detection.detectedAt ? <span>Detected {relativeTime(detection.detectedAt)}</span> : null}
          </p>

          {detection.matchedFiles.length > 0 ? (
            <PathChips paths={detection.matchedFiles} tone="border-destructive/30 bg-destructive/10 text-destructive/90" />
          ) : null}

          {/* The two commits are labelled apart: the first is the breach, the
              latest is merely the newest commit still breaching. */}
          {firstSha || latestSha ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              {firstSha ? (
                <span>
                  First breaching commit <span className="font-mono text-foreground/80">{firstSha}</span>
                </span>
              ) : null}
              {latestSha && latestSha !== firstSha ? (
                <span>
                  Latest breach seen at <span className="font-mono text-foreground/80">{latestSha}</span>
                </span>
              ) : null}
            </p>
          ) : null}

          {detection.examinedPaths.length > 0 ? (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                Detection evidence ({detection.examinedPaths.length} paths examined)
              </summary>
              <div className="mt-1.5">
                <PathChips paths={detection.examinedPaths} tone="border-border bg-muted/50 text-muted-foreground" />
              </div>
            </details>
          ) : null}
        </section>

        {/* --- Resolution: only when the row carries one. --- */}
        {cycle.resolution ? (
          <section
            className="space-y-1.5 border-t border-border pt-3"
            aria-label="Resolution"
            data-testid="resolution-block"
          >
            {cycle.resolution.method === "current_state" ? (
              <AutomaticProof resolution={cycle.resolution} />
            ) : (
              <HumanResolution resolution={cycle.resolution} />
            )}
            {cycle.resolution.resolvedAt ? (
              <p className="text-xs text-muted-foreground">
                Closed {relativeTime(cycle.resolution.resolvedAt)}
              </p>
            ) : null}
          </section>
        ) : cycle.status === "satisfied" ? (
          // A closed cycle with no resolution proof. Named explicitly so it is
          // never read as a verified resolution.
          <section
            className="space-y-1 border-t border-border pt-3"
            aria-label="Resolution"
            data-testid="resolution-legacy"
          >
            <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
              <CirclePauseIcon className="size-3.5 shrink-0" />
              Closed by an earlier scan
            </p>
            <p className="text-xs text-muted-foreground">
              No verification proof was recorded for this cycle, so Veben cannot claim the breach was
              checked and closed.
            </p>
          </section>
        ) : null}

        {cycle.status === "superseded" ? (
          <p className="flex items-start gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            <CirclePauseIcon className="mt-0.5 size-3.5 shrink-0" />
            <span>
              The Foundation rule was deleted, so this breach was superseded. It is no longer an
              active alert and stays here as audit history.
            </span>
          </p>
        ) : null}

        {cycle.isRuleActive === false ? (
          <p className="text-xs text-muted-foreground">The rule behind this breach is currently paused.</p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <p className="text-xs text-muted-foreground">{relativeTime(cycle.createdAt)}</p>
          {actionable ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                aria-label={`Resolve violation: ${cycle.rule}`}
                onClick={() => setDecision("resolved")}
              >
                Resolve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Dismiss as false positive: ${cycle.rule}`}
                onClick={() => setDecision("dismissed")}
              >
                Dismiss as false positive
              </Button>
            </div>
          ) : null}
        </div>

        <FoundationLifecycle violationId={cycle.id} rule={cycle.rule} projectId={projectId} />
      </CardContent>

      {decision ? (
        <FoundationResolutionDialog
          key={`${cycle.id}-${decision}`}
          violationId={cycle.id}
          rule={cycle.rule}
          projectId={projectId}
          kind={decision}
          open
          onOpenChange={(next) => {
            if (!next) setDecision(null);
          }}
        />
      ) : null}
    </Card>
  );
}
