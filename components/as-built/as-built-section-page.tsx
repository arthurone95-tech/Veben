"use client";

import * as React from "react";
import { BoxesIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";

/** Shared shell for the dedicated As-Built section pages (/as-built/snapshots,
 *  /as-built/runtime-errors, /as-built/inspections, /as-built/deployments,
 *  /as-built/recent-commits): breadcrumb header + project picker + the full,
 *  uncapped list rendered by the caller.
 *
 *  The breadcrumb bar stays pinned below the app header on large screens
 *  (lg:sticky) so the user always knows where they are; on smaller screens it
 *  scrolls away with the page. The project name is intentionally not shown here
 *  because the ProjectPicker dropdown already displays it. */
export function AsBuiltSectionPage({
  projects,
  projectId,
  workspaceId,
  sectionLabel,
  sectionPath,
  children,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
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
    <div>
      <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
        <PageBreadcrumb
          items={[
            { label: "As-Built", href: `/as-built?${params.toString()}` },
            { label: sectionLabel },
          ]}
        />
        <ProjectPicker projects={projects} value={projectId} basePath={sectionPath} />
      </div>

      <div className="mt-4 md:mt-5">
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
    </div>
  );
}