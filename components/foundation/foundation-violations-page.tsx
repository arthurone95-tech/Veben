"use client";

import { FileTextIcon, ShieldAlertIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { relativeTime } from "@/lib/utils/relative-time";
import type { FoundationViolationListRow } from "@/lib/actions/foundation";

const SECTION_PATH = "/drift/foundation-violations";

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
 */
export function FoundationViolationsPage({
  projects,
  projectId,
  workspaceId,
  projectName,
  violations,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  workspaceId: string | null;
  projectName: string | null;
  violations: FoundationViolationListRow[] | null;
}) {
  usePersistedProject({ projects, projectId, basePath: SECTION_PATH });

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);
  const driftHref = `/drift?${params.toString()}`;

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
        ) : violations && violations.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground" data-testid="violations-total">
              {violations.length} open {violations.length === 1 ? "violation" : "violations"}
            </p>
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
        ) : (
          <EmptyState
            icon={<ShieldAlertIcon className="size-6" />}
            title="No open violations"
            description="Every active Foundation rule currently holds for this project."
          />
        )}
      </div>
    </div>
  );
}
