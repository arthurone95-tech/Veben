"use client";

import * as React from "react";
import { BoxesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";

/** Shared shell for the dedicated As-Built section pages (/as-built/snapshots,
 *  /as-built/runtime-errors, /as-built/inspections, /as-built/deployments,
 *  /as-built/recent-commits): breadcrumb header + project picker + the full,
 *  uncapped list rendered by the caller. */
export function AsBuiltSectionPage({
  projects,
  projectId,
  projectName,
  workspaceId,
  sectionLabel,
  sectionPath,
  children,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  projectName: string | null;
  workspaceId: string | null;
  sectionLabel: string;
  sectionPath: string;
  children: React.ReactNode;
}) {
  usePersistedProject({ projects, projectId, basePath: sectionPath });

  const params = new URLSearchParams();
  if (workspaceId) params.set("ws", workspaceId);
  if (projectId) params.set("project", projectId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PageBreadcrumb
            items={[
              { label: "As-Built", href: `/as-built?${params.toString()}` },
              { label: sectionLabel },
            ]}
          />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">{sectionLabel}</h1>
          {projectName ? <Badge variant="outline">{projectName}</Badge> : null}
        </div>
        <ProjectPicker projects={projects} value={projectId} basePath={sectionPath} />
      </div>

      {projectId ? (
        children
      ) : (
        <EmptyState
          icon={<BoxesIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to browse its As-Built records."
        />
      )}
    </div>
  );
}