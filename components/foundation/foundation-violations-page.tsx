"use client";

import * as React from "react";
import {
  ArchiveIcon,
  CirclePauseIcon,
  FileTextIcon,
  ShieldAlertIcon,
  ShieldQuestionMarkIcon,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FoundationCycleCard } from "@/components/foundation/foundation-cycle-card";
import type {
  FoundationClosedCyclesResult,
  FoundationViolationListRow,
  FoundationViolationsPageResult,
} from "@/lib/actions/foundation";

const SECTION_PATH = "/drift/foundation-violations";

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
}: {
  result: FoundationViolationsPageResult;
  projectId: string;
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
      <ul className="space-y-3" data-testid="foundation-violations-list">
        {result.violations.map((v) => (
          <li key={v.id}>
            <FoundationCycleCard cycle={v} projectId={projectId} showActions />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The closed view: resolved, superseded, and proofless earlier closures.
 *
 * Named "closed" rather than "resolved" because a superseded cycle is closed
 * without ever being resolved - its rule was deleted - and a `satisfied` closure
 * carries no resolution at all. A tab labelled "resolved" would misdescribe two
 * of the three.
 *
 * This list makes the Blueprint's promise true: a deleted rule's breach stops
 * being an alert but stays readable here.
 */
function ClosedCycles({
  result,
  projectId,
}: {
  result: FoundationClosedCyclesResult | null;
  projectId: string;
}) {
  if (result?.state === "unauthorized") {
    return (
      <EmptyState
        icon={<ShieldAlertIcon className="size-6" />}
        title="No access"
        description="You do not have access to this project, so Veben is not reporting its Foundation history."
      />
    );
  }
  if (!result || result.state === "none") {
    return (
      <EmptyState
        icon={<ArchiveIcon className="size-6" />}
        title="No closed cycles yet"
        description="This project has no resolved, superseded, or earlier-closed Foundation cycle. This is not a statement that its rules hold."
      />
    );
  }

  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="closed-total">
        {result.cycles.length} closed {result.cycles.length === 1 ? "cycle" : "cycles"}
      </p>
      {result.truncated ? (
        <p
          className="rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          data-testid="closed-truncated"
        >
          Showing the most recent {result.cycles.length} closed cycles. Older ones are not listed here.
        </p>
      ) : null}
      <ul className="space-y-3" data-testid="foundation-closed-list">
        {result.cycles.map((c) => (
          <li key={c.id}>
            <FoundationCycleCard cycle={c} projectId={projectId} />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Dedicated Foundation Violations page (/drift/foundation-violations).
 *
 * The Drift dashboard card is a capped preview; this page is the complete
 * surface for a project's Foundation cycles. It deliberately reuses the existing
 * dashboard shell (sticky breadcrumb bar + ProjectPicker, mirroring
 * AsBuiltSectionPage) rather than introducing a modal, and it renders one entry
 * per breach cycle - the Foundation rule is the unit, never the file or the
 * commit, so a rule breached by several files stays a single entry with all of
 * its evidence.
 *
 * The open view answers a compliance question and keeps the five honest states
 * that question needs. The closed view answers a history question and is
 * deliberately not worded as a compliance claim: "no closed cycles" is not
 * "the Foundation holds".
 */
export function FoundationViolationsPage({
  projects,
  projectId,
  workspaceId,
  projectName,
  result,
  closed,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  workspaceId: string | null;
  projectName: string | null;
  result: FoundationViolationsPageResult | null;
  closed: FoundationClosedCyclesResult | null;
}) {
  usePersistedProject({ projects, projectId, basePath: SECTION_PATH });
  const [view, setView] = React.useState<"open" | "closed" | "all">("open");

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);
  const driftHref = `/drift?${params.toString()}`;

  const openCycles: FoundationViolationListRow[] = result?.state === "violations" ? result.violations : [];
  const closedCycles: FoundationViolationListRow[] = closed?.state === "cycles" ? closed.cycles : [];

  const views = [
    { id: "open" as const, label: "Open", count: openCycles.length },
    { id: "closed" as const, label: "Closed", count: closedCycles.length },
    { id: "all" as const, label: "All", count: openCycles.length + closedCycles.length },
  ];

  return (
    <div>
      <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
        <PageBreadcrumb items={[{ label: "Drift", href: driftHref }, { label: "Foundation violations" }]} />
        <ProjectPicker projects={projects} value={projectId} basePath={SECTION_PATH} />
      </div>

      <div className="mt-4 space-y-4 md:mt-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Foundation violations</h1>
            <p className="text-sm text-muted-foreground">
              {projectName
                ? `Open breaches of non-negotiable constraints in ${projectName}, and the history of the cycles already closed.`
                : "Open breaches of non-negotiable constraints, and the history of the cycles already closed."}
            </p>
          </div>
          <Button nativeButton={false} render={<a href={driftHref} />} variant="outline">
            Back to Drift
          </Button>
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
                  onClick={() => setView(v.id)}
                >
                  {v.label}
                  <span className="text-xs opacity-70">{v.count}</span>
                </Button>
              ))}
            </div>

            {view === "open" ? (
              <OpenCycles result={result} projectId={projectId} />
            ) : view === "closed" ? (
              <ClosedCycles result={closed} projectId={projectId} />
            ) : (
              <div className="space-y-6" data-testid="view-all">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      Open
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <OpenCycles result={result} projectId={projectId} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                      <FileTextIcon className="size-3.5" />
                      Closed
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ClosedCycles result={closed} projectId={projectId} />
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
