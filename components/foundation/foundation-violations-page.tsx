"use client";

import * as React from "react";
import {
  CirclePauseIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldQuestionMarkIcon,
  XCircleIcon,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FoundationCycleCard } from "@/components/foundation/foundation-cycle-card";
import type {
  FoundationClosedCyclesResult,
  FoundationViolationListRow,
  FoundationViolationsPageResult,
} from "@/lib/actions/foundation";

/**
 * Which cycle is expanded, shared by every list on the page.
 *
 * One id for the whole page rather than one flag per row: opening a cycle
 * closes whichever one was open, including across the Open, Resolved and
 * Dismissed lists in the "All" view. Cycle ids are unique, so a single value
 * cannot expand two rows.
 */
interface Expansion {
  expandedId: string | null;
  onToggle: (id: string, expanded: boolean) => void;
}

/** Paused rules and the breaches they are holding, disclosed rather than hidden. */
function ParkedNote({ pausedRules, parked }: { pausedRules: number; parked: number }) {
  if (pausedRules === 0) return null;
  return (
    <p
      className="flex items-start gap-2 rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
      data-testid="parked-note"
    >
      <CirclePauseIcon className="mt-0.5 size-3.5 shrink-0" />
      <span>
        {pausedRules === 1 ? "1 paused rule is" : `${pausedRules} paused rules are`} excluded from this list
        {parked > 0
          ? `, including ${parked} open ${parked === 1 ? "breach" : "breaches"} held back. A paused rule is not treated as satisfied, and it returns to this list on the next capture.`
          : ". A paused rule is not treated as satisfied."}
      </span>
    </p>
  );
}

/**
 * The open view: the compliance claim plus the open breaches behind it.
 *
 * Every state the action can return keeps its own message, and the page never
 * renders "no violations" for a project that was never scanned, that has no
 * rules, or that the viewer cannot access, because each of those would be a
 * claim Veben has not earned (docs/20 Group A step 6).
 */
function OpenCycles({
  result,
  projectId,
  expansion,
}: {
  result: FoundationViolationsPageResult;
  projectId: string;
  expansion: Expansion;
}) {
  const pausedRules = result.state === "unauthorized" ? 0 : result.pausedRules;
  const parked = result.state === "violations" ? result.parkedByPausedRules : 0;

  if (result.state === "unauthorized") {
    return (
      <EmptyState
        icon={<ShieldAlertIcon className="size-6" />}
        title="No access"
        description="You do not have access to this project, so Veben is not reporting its Foundation state."
      />
    );
  }
  if (result.state === "no_rules") {
    return (
      <EmptyState
        icon={<ShieldAlertIcon className="size-6" />}
        title="No Foundation rules"
        description="This project has no active Foundation rule, so there is nothing to verify yet. Add a rule in the Blueprint to start checking."
      />
    );
  }
  if (result.state === "unscanned") {
    return (
      <div className="space-y-3" data-testid="state-unscanned">
        <EmptyState
          icon={<ShieldQuestionMarkIcon className="size-6" />}
          title="Not checked yet"
          description={`This project has ${
            result.activeRules === 1 ? "1 active rule" : `${result.activeRules} active rules`
          } but no capture yet, so Veben has not verified anything. Run a capture to check ${
            result.activeRules === 1 ? "it" : "them"
          }.`}
        />
        <ParkedNote pausedRules={pausedRules} parked={0} />
      </div>
    );
  }
  if (result.state === "clean") {
    return (
      <div className="space-y-3" data-testid="state-clean">
        <EmptyState
          icon={<ShieldAlertIcon className="size-6" />}
          title="No open violations"
          description={`This project has been captured and no active rule currently has an open breach${
            result.activeRules === 1 ? " in its single active rule" : ` in its ${result.activeRules} active rules`
          }.`}
        />
        <ParkedNote pausedRules={pausedRules} parked={result.parkedByPausedRules} />
      </div>
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="violations-total">
        {result.violations.length} open {result.violations.length === 1 ? "violation" : "violations"}
      </p>
      <ParkedNote pausedRules={pausedRules} parked={parked} />
      <ul
        className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
        data-testid="foundation-violations-list"
      >
        {result.violations.map((v) => (
          <li key={v.id}>
            <FoundationCycleCard
              cycle={v}
              projectId={projectId}
              showActions
              expanded={expansion.expandedId === v.id}
              onExpandedChange={(next) => expansion.onToggle(v.id, next)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The shared access gate for the two history views.
 *
 * A project the viewer cannot see must not render as an empty history: that
 * would read as "nothing happened here", which is a claim about a project Veben
 * was not allowed to look at.
 */
function HistoryGate({ unauthorized }: { unauthorized: boolean }) {
  if (!unauthorized) return null;
  return (
    <EmptyState
      icon={<ShieldAlertIcon className="size-6" />}
      title="No access"
      description="You do not have access to this project, so Veben is not reporting its Foundation history."
    />
  );
}

/**
 * Dedicated Foundation Violations page (/projects/[projectId]/drift/foundation-violations).
 *
 * The Drift dashboard card is a capped preview; this page is the complete
 * surface for a project's Foundation cycles. Project identity and navigation
 * come from the project-scoped layout, so this page renders content only, and it
 * renders one entry per breach cycle - the Foundation rule is the unit, never the
 * file or the commit, so a rule breached by several files stays a single entry
 * with all of its evidence.
 *
 * The open view answers a compliance question and keeps the five honest states
 * that question needs. The closed view answers a history question and is
 * deliberately not worded as a compliance claim: "no closed cycles" is not
 * "the Foundation holds".
 */
function ResolvedCycles({
  cycles,
  truncated,
  projectId,
  expansion,
}: {
  cycles: FoundationViolationListRow[];
  truncated?: boolean;
  projectId: string | null;
  expansion: Expansion;
}) {
  if (cycles.length === 0) {
    return (
      <EmptyState
        icon={<ShieldCheckIcon className="size-6" />}
        title="No resolved cycles yet"
        description="Violations that Veben automatically verified as no longer present will appear here."
      />
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="resolved-total">
        {cycles.length} resolved {cycles.length === 1 ? "cycle" : "cycles"}
      </p>
      {truncated ? (
        <p
          className="rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          data-testid="resolved-truncated"
        >
          Showing the most recent {cycles.length} resolved cycles. Older ones are not listed here.
        </p>
      ) : null}
      <ul
        className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
        data-testid="foundation-resolved-list"
      >
        {cycles.map((c) => (
          <li key={c.id}>
            <FoundationCycleCard
              cycle={c}
              projectId={projectId ?? ""}
              expanded={expansion.expandedId === c.id}
              onExpandedChange={(next) => expansion.onToggle(c.id, next)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function DismissedCycles({
  cycles,
  truncated,
  projectId,
  expansion,
}: {
  cycles: FoundationViolationListRow[];
  truncated?: boolean;
  projectId: string | null;
  expansion: Expansion;
}) {
  if (cycles.length === 0) {
    return (
      <EmptyState
        icon={<XCircleIcon className="size-6" />}
        title="No dismissed cycles yet"
        description="Violations explicitly dismissed by the user will appear here."
      />
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="dismissed-total">
        {cycles.length} dismissed {cycles.length === 1 ? "cycle" : "cycles"}
      </p>
      {truncated ? (
        <p
          className="rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          data-testid="dismissed-truncated"
        >
          Showing the most recent {cycles.length} dismissed cycles. Older ones are not listed here.
        </p>
      ) : null}
      <ul
        className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
        data-testid="foundation-dismissed-list"
      >
        {cycles.map((c) => (
          <li key={c.id}>
            <FoundationCycleCard
              cycle={c}
              projectId={projectId ?? ""}
              expanded={expansion.expandedId === c.id}
              onExpandedChange={(next) => expansion.onToggle(c.id, next)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

export function FoundationViolationsPage({
  projectId,
  projectName,
  result,
  closed,
}: {
  projectId: string | null;
  projectName: string | null;
  result: FoundationViolationsPageResult | null;
  closed: FoundationClosedCyclesResult | null;
}) {
  const [view, setView] = React.useState<"open" | "resolved" | "dismissed" | "all">("open");
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const expansion = React.useMemo<Expansion>(
    () => ({
      expandedId,
      // Closing only clears the id if it is still this row's, so a late close
      // from a row that was already replaced cannot collapse the new one.
      onToggle: (id, expanded) =>
        setExpandedId((current) => (expanded ? id : current === id ? null : current)),
    }),
    [expandedId],
  );

  const openCycles: FoundationViolationListRow[] = result?.state === "violations" ? result.violations : [];
  const historyUnauthorized = closed?.state === "unauthorized";
  const closedCycles: FoundationViolationListRow[] =
    closed?.state === "cycles" ? closed.cycles : [];

  // Resolved means Veben's own current-state verification found the violation
  // gone; Dismissed means a person chose not to treat the detection as an active
  // breach. The two are separated by `resolution_method`, never by `status`,
  // because both share the stored `resolved` status and a reader that inferred it
  // from `status` would report a dismissal as a verified fix.
  const resolvedCycles = historyUnauthorized
    ? []
    : closedCycles.filter((c) => c.resolution?.method === "current_state");
  const dismissedCycles = historyUnauthorized
    ? []
    : closedCycles.filter((c) => c.resolution?.method === "human_dismissed");

  const views = [
    { id: "open" as const, label: "Open", count: openCycles.length },
    { id: "resolved" as const, label: "Resolved", count: resolvedCycles.length },
    { id: "dismissed" as const, label: "Dismissed", count: dismissedCycles.length },
    { id: "all" as const, label: "All", count: openCycles.length + resolvedCycles.length + dismissedCycles.length },
  ];

  return (
    <div>
      <div className="mt-4 space-y-4 md:mt-5">
        <div className="space-y-1">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Foundation violations</h1>
          <p className="text-sm text-muted-foreground">
            {projectName
              ? `Open breaches of non-negotiable constraints in ${projectName}, and the history of the cycles already closed.`
              : "Open breaches of non-negotiable constraints, and the history of the cycles already closed."}
          </p>
        </div>

        {!projectId ? (
          <EmptyState
            icon={<ShieldAlertIcon className="size-6" />}
            title="Select a project"
            description="Choose a project to review its Foundation violations."
          />
        ) : !result ? (
          <EmptyState
            icon={<ShieldQuestionMarkIcon className="size-6" />}
            title="Nothing to show"
            description="Veben could not load this project's Foundation state."
          />
        ) : (
          <>
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Foundation cycle view"
              data-testid="cycle-views"
            >
              {views.map((v) => (
                <Button
                  key={v.id}
                  size="sm"
                  variant={view === v.id ? "default" : "ghost"}
                  aria-pressed={view === v.id}
                  onClick={() => {
                    setView(v.id);
                    // A row left open in another view should not reappear open.
                    setExpandedId(null);
                  }}
                >
                  {v.label}
                  <span className="text-xs opacity-70">{v.count}</span>
                </Button>
              ))}
            </div>

            {view === "open" ? (
              <OpenCycles result={result} projectId={projectId} expansion={expansion} />
            ) : view === "resolved" ? (
              <>
                <HistoryGate unauthorized={historyUnauthorized} />
                {!historyUnauthorized ? (
                  <ResolvedCycles
                    cycles={resolvedCycles}
                    truncated={closed?.state === "cycles" ? closed.truncated : false}
                    projectId={projectId}
                    expansion={expansion}
                  />
                ) : null}
              </>
            ) : view === "dismissed" ? (
              <>
                <HistoryGate unauthorized={historyUnauthorized} />
                {!historyUnauthorized ? (
                  <DismissedCycles
                    cycles={dismissedCycles}
                    truncated={closed?.state === "cycles" ? closed.truncated : false}
                    projectId={projectId}
                    expansion={expansion}
                  />
                ) : null}
              </>
            ) : (
              <div className="space-y-6" data-testid="view-all">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Open</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <OpenCycles result={result} projectId={projectId} expansion={expansion} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <ShieldCheckIcon className="size-3.5" />
                      Resolved
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {!historyUnauthorized ? (
                    <ResolvedCycles
                      cycles={resolvedCycles}
                      truncated={closed?.state === "cycles" ? closed.truncated : false}
                      projectId={projectId}
                      expansion={expansion}
                    />
                  ) : null}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <XCircleIcon className="size-3.5" />
                      Dismissed
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {!historyUnauthorized ? (
                      <DismissedCycles
                        cycles={dismissedCycles}
                        truncated={closed?.state === "cycles" ? closed.truncated : false}
                        projectId={projectId}
                        expansion={expansion}
                      />
                    ) : null}
                  </CardContent>
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}