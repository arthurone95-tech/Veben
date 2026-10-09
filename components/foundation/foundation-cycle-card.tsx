"use client";

import * as React from "react";
import {
  ChevronDownIcon,
  CirclePauseIcon,
  Loader2Icon,
  XCircleIcon,
} from "lucide-react";
import {
  getFoundationInspectAction,
  type FoundationInspectView,
} from "@/lib/actions/foundation";
import type {
  FoundationResolutionView,
  FoundationViolationListRow,
  FoundationViolationResolutionKind,
} from "@/lib/actions/foundation";
import { relativeTime } from "@/lib/utils/relative-time";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FoundationLifecycle } from "@/components/foundation/foundation-lifecycle";
import { FoundationResolutionDialog } from "@/components/foundation/foundation-resolution-dialog";
import {
  AutomaticProof,
  BranchesExamined,
  CommitsSection,
  CoverageNote,
  DiffsSection,
  PathChips,
  shortSha,
} from "@/components/foundation/foundation-evidence";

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

/** Shared look of the row actions: compact and bordered. They keep their natural
 *  width at every size - small buttons pushed to the right, never stretched. */
const ACTION_BUTTON_CLASS =
  "h-7 gap-1 px-2.5 text-xs border-foreground/25 bg-background font-medium text-foreground hover:bg-muted";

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

/** A person's decision. Never styled or worded as a verification. */
function HumanResolution({ resolution }: { resolution: FoundationResolutionView }) {
  const dismissed = resolution.method === "human_dismissed";
  return (
    <div className="space-y-1.5" data-testid={dismissed ? "resolution-dismissed" : "resolution-human"}>
      <p className="flex items-center gap-1.5 text-sm font-medium text-deviation">
        <XCircleIcon className="size-3.5 shrink-0" />
        {dismissed ? "Dismissed as a false positive" : "Dismissed as a false positive"}
      </p>
      <p className="text-xs text-muted-foreground" data-testid="no-machine-verification">
        No repository state was examined. The user explicitly chose not to treat this detected violation as an active breach.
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
  expanded: expandedProp,
  onExpandedChange,
}: {
  cycle: FoundationViolationListRow;
  projectId: string;
  /** Resolution controls. Only the open list may offer them. */
  showActions?: boolean;
  /**
   * Controlled expansion. The page passes these so only one cycle is open at a
   * time: opening another row closes this one. When omitted, the card manages
   * its own state, so it still works anywhere it is used on its own.
   */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const [decision, setDecision] = React.useState<FoundationViolationResolutionKind | null>(null);
  // The recorded evidence the Drift Inspect dialog shows (commit author and
  // branch, cited commits, the diff of the matched files, branches examined,
  // the evaluator, coverage). It is read with the same action the dialog uses,
  // and only once the row is expanded: the diff is a GitHub read, and this page
  // lists every open violation, so fetching it per row on load would be a
  // request per breach for something most readers never open.
  const [inspect, setInspect] = React.useState<FoundationInspectView | null>(null);
  const [inspectLoading, setInspectLoading] = React.useState(false);
  const [inspectError, setInspectError] = React.useState<string | null>(null);
  const inspectKey = React.useRef<string | null>(null);
  const [localExpanded, setLocalExpanded] = React.useState(false);
  const controlled = expandedProp !== undefined;
  const expanded = controlled ? expandedProp : localExpanded;
  const setExpanded = React.useCallback(
    (next: boolean) => {
      if (!controlled) setLocalExpanded(next);
      onExpandedChange?.(next);
    },
    [controlled, onExpandedChange],
  );
  const status = STATUS_PRESENTATION[cycle.status] ?? {
    label: cycle.status,
    badge: "secondary" as const,
  };
  const actionable = showActions && cycle.status === "open";
  const detection = cycle.detection;
  // The page's own lists are capped for the payload; the Inspect read is not.
  // Once it has loaded, its lists are the complete ones, so both surfaces list
  // the same files and paths.
  const matchedFiles = inspect?.matchedFiles ?? detection.matchedFiles;
  const examinedPaths = inspect?.examinedPaths ?? detection.examinedPaths;
  const firstSha = shortSha(detection.firstCommitSha);
  const latestSha = shortSha(detection.latestCommitSha);
  const summary = detection.summary || `Breached the rule "${cycle.rule}".`;
  const closure = closureLabel(cycle);
  const detailsId = `cycle-details-${cycle.id}`;
  const fileCount = matchedFiles.length;

  React.useEffect(() => {
    if (!expanded) return;
    const key = `${projectId}:${cycle.id}:${cycle.status}`;
    // One read per cycle and status. A status change (the row was resolved or
    // dismissed and the page refreshed) reads again, so the evidence never
    // describes a state the row has left.
    if (inspectKey.current === key) return;
    inspectKey.current = key;
    setInspect(null);
    setInspectError(null);
    if (!projectId) {
      setInspectError("Veben did not return this violation's recorded evidence.");
      return;
    }
    setInspectLoading(true);
    void (async () => {
      try {
        const result = await getFoundationInspectAction(projectId, cycle.id);
        if (inspectKey.current !== key) return;
        if (!result) {
          setInspectError("Veben did not return this violation for the selected project.");
        } else {
          setInspect(result);
        }
      } catch {
        if (inspectKey.current !== key) return;
        setInspectError("This violation's evidence could not be read right now.");
      }
      setInspectLoading(false);
    })();
  }, [expanded, projectId, cycle.id, cycle.status]);

  return (
    <div
      className={cn(
        // `@container`: the layout below reacts to the width of this row, not the
        // window. With the sidebar open, a 1000px window leaves the list far
        // narrower than a viewport breakpoint would suggest.
        "@container relative px-4 py-3 transition-colors",
        expanded
          ? // The opened row and its details are one unit: a tinted ground, an
            // accent bar down the leading edge, and the details sitting inside
            // that same ground as an inset panel. The bar is a pseudo-element
            // painted with the `bg-primary` token rather than a box-shadow built
            // from `hsl(var(--primary))`, which only works while the token is
            // stored as bare HSL channels. No drop shadow: it would make the row
            // float like a card.
            "bg-muted/50 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary"
          : "hover:bg-muted/30",
      )}
      data-testid={`foundation-cycle-${cycle.status}`}
      data-expanded={expanded ? "true" : undefined}
    >
      <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-start @2xl:gap-4">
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

        {/*
          Small bordered buttons, always flush right. The border is what keeps
          them reading as controls rather than more description text, and it uses
          the foreground token so it holds in both themes. On a narrow row the
          group simply drops under the text and stays on the right on one line;
          it only wraps if the row is too narrow for both, and never overflows.
        */}
        <div
          className="flex flex-wrap items-center justify-end gap-1.5 @2xl:shrink-0"
          data-testid="cycle-actions"
          role="group"
          aria-label={`Actions for ${cycle.rule}`}
        >
          {actionable ? (
            <Button
              size="sm"
              variant="outline"
              className={ACTION_BUTTON_CLASS}
              aria-label={`Dismiss as false positive: ${cycle.rule}`}
              title="Dismiss as a false positive"
              onClick={() => setDecision("dismissed")}
            >
              Dismiss
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            className={ACTION_BUTTON_CLASS}
            aria-expanded={expanded}
            aria-controls={detailsId}
            aria-label={`${expanded ? "Hide" : "View"} details for ${cycle.rule}`}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Hide details" : "View details"}
            <ChevronDownIcon className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Full detail. Hidden, not unmounted, until the row is expanded. It is an
          inset panel: `bg-background` sits lighter than the tinted row in light
          mode and darker in dark mode, so it reads as a recessed surface that
          belongs to this row in both, with the same hairline border the rest of
          the page uses. */}
      <div
        id={detailsId}
        hidden={!expanded}
        className="mt-3 space-y-3 rounded-lg border border-border bg-background p-3"
      >
        {/*
          Detection: what the scan found. Never edited by a resolution.

          The summary, the method, the verdict, the detected-at time and the first
          breaching commit are all already in the collapsed row directly above, at
          full size. Repeating them here meant the expanded panel opened with a
          paragraph the reader had just read, and pushed the evidence - the part
          that is genuinely new here - below the fold. So this block starts at the
          evidence and keeps only the fields the collapsed row truncates: the
          matched files, the paths examined, and the *latest* commit still
          breaching, which the collapsed row has no room for.
        */}
        <section className="space-y-1.5" aria-label="Detection" data-testid="detection-block">
          {/* The verdict and the method that produced it are *not* in the
              collapsed row, so they belong here rather than being removed: they
              are what distinguishes a deterministic finding from a model's. */}
          {detection.method || detection.verdict || inspect?.evaluator ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {detection.method ? <span className="font-medium">{detection.method}</span> : null}
              {detection.verdict ? <span>Verdict: {detection.verdict}</span> : null}
              {inspect?.evaluator ? (
                <span>
                  Evaluator: <span className="font-mono">{inspect.evaluator}</span>
                </span>
              ) : null}
            </p>
          ) : null}

          {matchedFiles.length > 0 ? (
            <PathChips paths={matchedFiles} tone="border-destructive/30 bg-destructive/10 text-destructive/90" />
          ) : null}

          {/* The collapsed row shows the *first* breaching commit; the latest one
              is only distinguishable here, and it is the commit a reader fixing
              the breach needs to look at. */}
          {latestSha && latestSha !== firstSha ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              <span>
                Latest breach seen at{" "}
                <span className="font-mono text-foreground/80">{latestSha}</span>
              </span>
            </p>
          ) : null}

          {examinedPaths.length > 0 ? (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                Detection evidence ({examinedPaths.length} paths examined)
              </summary>
              <div className="mt-1.5">
                <PathChips paths={examinedPaths} tone="border-border bg-muted/50 text-muted-foreground" />
              </div>
            </details>
          ) : null}
        </section>

        {/*
          The recorded evidence, in the same blocks the Drift Inspect dialog
          renders (foundation-evidence.tsx), read through the same action. It
          loads when the row is first expanded; until then, or if it cannot be
          read, the reason is stated rather than the blocks being left out.
        */}
        <section
          className="space-y-2 border-t border-border pt-3"
          aria-label="Recorded evidence"
          aria-busy={inspectLoading}
          data-testid="recorded-evidence"
        >
          {inspectLoading ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
              Reading the recorded evidence…
            </p>
          ) : inspectError ? (
            <p className="text-xs text-destructive">{inspectError}</p>
          ) : inspect ? (
            <>
              {/* The latest breaching commit is already in the detection block above. */}
              <CommitsSection view={inspect} showLatest={false} />
              <CoverageNote view={inspect} />
              <DiffsSection view={inspect} />
              <BranchesExamined view={inspect} />
            </>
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
        {/* A superseded row already says its rule was deleted above. */}
        {cycle.isRuleActive === null && cycle.status !== "superseded" ? (
          <p className="text-xs text-muted-foreground">
            The Foundation rule was deleted, so this breach is historical.
          </p>
        ) : null}

        {/*
          Collapsed until the reader clicks "Show lifecycle"; expanding the row
          does not open it or fetch anything. The key follows `expanded`, so
          closing the details (or opening another row, which closes this one)
          discards the lifecycle's own open state - it is collapsed again the
          next time this row is expanded. Read-only: this changes no cycle and
          writes nothing.
        */}
        <FoundationLifecycle
          key={expanded ? "expanded" : "collapsed"}
          violationId={cycle.id}
          rule={cycle.rule}
          projectId={projectId}
        />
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