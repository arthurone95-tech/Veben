"use client";

import { GitCompareIcon } from "lucide-react";
import type { BlueprintRevision } from "@/lib/actions/blueprint";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { RevisionLogCard } from "@/components/blueprint/revision-log-card";

/** Dedicated /blueprint/revisions page: full Revision Log with breadcrumb. */
export function RevisionsPage({
  projects,
  projectId,
  projectName,
  revisions,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  projectName: string | null;
  revisions: BlueprintRevision[];
  workspaceId: string | null;
}) {
  usePersistedProject({ projects, projectId, basePath: "/blueprint/revisions" });

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);

  if (!projectId) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <PageBreadcrumb items={[{ label: "Blueprint", href: "/blueprint" }, { label: "Revision log" }]} />
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Revision log</h1>
          </div>
          <ProjectPicker projects={projects} value={null} basePath="/blueprint/revisions" />
        </div>
        <EmptyState
          icon={<GitCompareIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to browse the revision history of its True North."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageBreadcrumb
            items={[{ label: "Blueprint", href: `/blueprint?${params.toString()}` }, { label: "Revision log" }]}
          />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Revision log</h1>
          {projectName ? <Badge variant="outline">{projectName}</Badge> : null}
        </div>
        <ProjectPicker projects={projects} value={projectId} basePath="/blueprint/revisions" />
      </div>

      <RevisionLogCard revisions={revisions} projectId={projectId} tall />
    </div>
  );
}