"use client";

import { GitCompareIcon } from "lucide-react";
import type { BlueprintRevision } from "@/lib/actions/blueprint";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { RevisionLogCard } from "@/components/blueprint/revision-log-card";

/** Dedicated /blueprint/revisions page: full Revision Log with breadcrumb. */
export function RevisionsPage({
  projects,
  projectId,
  revisions,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  revisions: BlueprintRevision[];
  workspaceId: string | null;
}) {
  usePersistedProject({ projects, projectId, basePath: "/blueprint/revisions" });

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);

  return (
    <div>
      <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
        <PageBreadcrumb
          items={[
            { label: "Blueprint", href: `/blueprint?${params.toString()}` },
            { label: "Revision log" },
          ]}
        />
        <ProjectPicker projects={projects} value={projectId} basePath="/blueprint/revisions" />
      </div>

      <div className="mt-4 md:mt-5">
        {projectId ? (
          <div className="space-y-3">
            <h1 className="font-sans text-lg font-semibold tracking-tight">Revision log</h1>
            <RevisionLogCard revisions={revisions} projectId={projectId} tall />
          </div>
        ) : (
          <EmptyState
            icon={<GitCompareIcon className="size-6" />}
            title="Select a project"
            description="Choose a project to browse the revision history of its True North."
          />
        )}
      </div>
    </div>
  );
}