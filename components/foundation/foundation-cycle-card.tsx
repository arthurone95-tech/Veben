"use client";

import * as React from "react";
import {
  ChevronDownIcon,
  CirclePauseIcon,
  FileTextIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  XCircleIcon,
} from "lucide-react";
import type {
  FoundationResolutionView,
  FoundationViolationListRow,
  FoundationViolationResolutionKind,
} from "@/lib/actions/foundation";
import { relativeTime } from "@/lib/utils/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

/**
 * One line saying how a closed cycle was closed, kept visible in the collapsed
 * row. The distinction between a verified closure and a person's decision is
 * the honest part of this page, so it is never hidden behind the details.
 */
function closureLabel(cycle: FoundationViolationListRow): string | null {
  const resolution = cycle.resolution;
  if (resolution) {
    if (resolution.method === "current_state") return "Verified against the repository";
    if (resolution.method === "human_dismissed") return "Dismissed as a false positive";
    return "Decided by a person";
  }
  if (cycle.status === "satisfied") return "Closed by an earlier scan, no proof";
  if (cycle.status === "superseded") return "Rule was deleted";
  return null;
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
 * One breach cycle, rendered as a compact row.
 *
 * Collapsed, it shows only what a reader scanning many cycles needs: the rule,
 * its status, a one-line summary, and a short line of facts (when, how many
 * files, the first breaching commit, and for closed cycles how they were
 * closed). Everything else - the full detection, the resolution proof, the
 * lifecycle trail - is one click away under "View details".
 *
 * The detail panel is kept in the page (hidden, not unmounted) so its content
 * is always present for assistive technology and tests; expanding it only
 * reveals it. The two blocks inside stay apart on purpose: a resolution never
 * edits a detection column, so presenting them as one list would imply a person
 * re-established the breach they were closing.
 *
 * The row has no outer border or card: the page wraps the list in a single
 * divided container, which is what lets many cycles sit on screen together.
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
  const [expanded, setExpanded] = React.useState(false);
  const status = STATUS_PRESENTATION[cycle.status] ?? {
    label: cycle.status,
    badge: "secondary" as const,
  };
  const actionable = showActions && cycle.status === "open";
  const detection = cycle.detection;
  const firstSha = shortSha(detection.firstCommitSha);
  const latestSha = shortSha(detection.latestCommitSha);
  const summary = detection.summary || `Breached the rule "${cycle.rule}".`;
  const closure = closureLabel(cycle);
  const detailsId = `cycle-details-${cycle.id}`;
  const fileCount = detection.matchedFiles.length;

  return (
    <div
      className="px-4 py-3 transition-colors hover:bg-muted/30"
      data-testid={`foundation-cycle-${cycle.status}`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-sm font-medium" title={cycle.rule}>
              {cycle.rule}
            </span>
            {cycle.cycle > 1 ? (
              <Badge variant="secondary" className="shrink-0 text-[11px]" data-testid="cycle-badge">
                Cycle {cycle.cycle}
              </Badge>
            ) : null}
            <Badge variant={status.badge} className="shrink-0">
              {status.label}
            </Badge>
          </div>
          <p className="truncate text-sm text-muted-foreground" title={summary}>
            {summary}
          </p>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
            <span>Detected {relativeTime(detection.detectedAt ?? cycle.createdAt)}</span>
            {fileCount > 0 ? <span>{fileCount === 1 ? "1 file" : `${fileCount} files`}</span> : null}
            {firstSha ? (
              <span>
                First breach <span className="font-mono text-foreground/80">{firstSha}</span>
              </span>
            ) : null}
            {closure ? <span className="text-foreground/80">{closure}</span> : null}
            {cycle.resolution?.resolvedAt ? <span>Closed {relativeTime(cycle.resolution.resolvedAt)}</span> : null}
            {cycle.isRuleActive === false ? <span>Rule paused</span> : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
          {actionable ? (
            <>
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
                title="Dismiss as a false positive"
                onClick={() => setDecision("dismissed")}
              >
                Dismiss
              </Button>
            </>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-controls={detailsId}
            aria-label={`${expanded ? "Hide" : "View"} details for ${cycle.rule}`}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Hide details" : "View details"}
            <ChevronDownIcon className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Full detail. Hidden, not unmounted, until the row is expanded. */}
      <div
        id={detailsId}
        hidden={!expanded}
        className="mt-3 space-y-3 border-t border-border pt-3"
      >
        {/* --- Detection: what the scan found. Never edited by a resolution. --- */}
        <section className="space-y-1.5" aria-label="Detection" data-testid="detection-block">
          <p className="text-sm text-muted-foreground">{summary}</p>

          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {detection.method ? <span className="font-medium">{detection.method}</span> : null}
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

        <FoundationLifecycle violationId={cycle.id} rule={cycle.rule} projectId={projectId} />
      </div>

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
    </div>
  );
}