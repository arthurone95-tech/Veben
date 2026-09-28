"use client";

import { CirclePauseIcon, FileTextIcon, ShieldAlertIcon, ShieldQuestionMarkIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { relativeTime } from "@/lib/utils/relative-time";
import type { FoundationViolationsPageResult } from "@/lib/actions/foundation";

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
 * Dedicated Foundation Violations page (/drift/foundation-violations).
 *
 * The Drift dashboard card is a capped preview; this page is the complete,
 * uncapped list of the selected project's open violations. It deliberately
 * reuses the existing dashboard shell (sticky breadcrumb bar + ProjectPicker,
 * mirroring AsBuiltSectionPage) rather than introducing a modal, and it renders
 * one entry per violation - the Foundation rule is the unit, never the file or
 * the commit, so a rule breached by several files stays a single entry with
 * all of its evidence.
 *
 * Every state the action can return gets its own message. The page never
 * renders "no violations" for a project that was never scanned, that has no
 * rules, or that the viewer cannot access, because each of those would be a
 * compliance claim Veben has not earned (docs/20 Group A step 6).
 */
export function FoundationViolationsPage({
  projects,
  projectId,
  workspaceId,
  projectName,
  result,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  workspaceId: string | null;
  projectName: string | null;
  result: FoundationViolationsPageResult | null;
}) {
  usePersistedProject({ projects, projectId, basePath: SECTION_PATH });

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);
  const driftHref = `/drift?${params.toString()}`;

  const violations = result?.state === "violations" ? result.violations : [];
  const pausedRules = result && result.state !== "unauthorized" ? result.pausedRules : 0;
  const parked = result?.state === "violations" ? result.parkedByPausedRules : 0;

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
                ? `Open breaches of non-negotiable constraints in ${projectName}.`
                : "Open breaches of non-negotiable constraints."}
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
        ) : result.state === "unauthorized" ? (
          <EmptyState
            icon={<ShieldAlertIcon className="size-6" />}
            title="No access"
            description="You do not have access to this project, so Veben is not reporting its Foundation state."
          />
        ) : result.state === "no_rules" ? (
          <EmptyState
            icon={<ShieldAlertIcon className="size-6" />}
            title="No Foundation rules"
            description="This project has no active Foundation rule, so there is nothing to verify yet. Add a rule in the Blueprint to start checking."
          />
        ) : result.state === "unscanned" ? (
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
        ) : result.state === "clean" ? (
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
        ) : (
          <>
            <p className="text-sm text-muted-foreground" data-testid="violations-total">
              {violations.length} open {violations.length === 1 ? "violation" : "violations"}
            </p>
            <ParkedNote pausedRules={pausedRules} parked={parked} />
            <ul className="space-y-3" data-testid="foundation-violations-list">
              {violations.map((v) => (
                <li key={v.id}>
                  <Card className="border-destructive/30">
                    <CardHeader className="pb-3">
                      <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base font-medium">
                        <span className="min-w-0 break-words">{v.rule}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          <Badge variant="destructive" className="uppercase">
                            {v.verdict}
                          </Badge>
                          {v.method === "ai" ? (
                            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                              AI
                            </span>
                          ) : null}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {v.summary ? (
                        <p className="text-sm text-muted-foreground">{v.summary}</p>
                      ) : null}

                      {v.matchedFiles.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1">
                          {v.matchedFiles.map((file) => (
                            <span
                              key={file}
                              className="inline-flex max-w-full items-center gap-1 truncate rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-[11px] text-destructive/90"
                            >
                              <FileTextIcon className="size-3 shrink-0" />
                              {file}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {v.commitSha ? v.commitSha.slice(0, 7) : "No commit evidence"}
                          {v.commitMessage ? ` - ${v.commitMessage}` : ""}
                        </p>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {relativeTime(v.createdAt)}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
