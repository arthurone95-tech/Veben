"use client";

import { usePathname } from "next/navigation";
import * as React from "react";
import { ProjectSwitcher } from "@/components/dashboard/project-switcher";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PROJECT_SECTIONS,
  PROJECT_SUBPAGES,
  projectHref,
  sectionFromProjectPath,
} from "@/lib/utils/project-paths";

/**
 * The crumbs for a project section path.
 *
 * A nested page names its parent section and then itself, so the bar reads
 * "Project / Drift / Foundation Violations" and the way back to Drift is a real
 * breadcrumb link. That is deliberate: a page-level "Back to <parent>" button
 * duplicates the crumb and drifts out of step with it.
 */
function breadcrumbForSection(section: string, projectId: string): { label: string; href?: string }[] {
  if (section === "") return [{ label: "Project Overview" }];

  const [root, ...rest] = section.split("/");
  const known = PROJECT_SECTIONS.find((s) => s.slug === root);
  if (!known) return [];

  if (rest.length === 0) return [{ label: known.label }];

  // The parent crumb stays a link back to the section's own page.
  const nested = PROJECT_SUBPAGES.find((p) => p.sectionPath === section);
  return [
    { label: known.label, href: projectHref(projectId, root) },
    { label: nested?.label ?? rest.join("/") },
  ];
}

/** The project id a project-scoped pathname refers to. */
function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "projects" || parts.length < 2) return null;
  return parts[1];
}

/**
 * Chrome shared by every project-scoped route.
 *
 * It answers the two questions the section pages used to leave ambiguous: which
 * project this is, and which part of it you are looking at. Because the switcher
 * operates on the URL, the section survives a project change without any page
 * having to know its own return path.
 */
export function ProjectShell({
  projectId,
  projectName,
  projects,
  children,
}: {
  projectId: string;
  projectName: string;
  projects: { id: string; name: string }[];
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const section = sectionFromProjectPath(pathname) ?? "";
  const rootHref = projectHref(projectId);

  // During a soft navigation the previous page stays mounted until the new
  // payload arrives, so `projectId` (from the server, still the old project) and
  // the pathname (already the new one) disagree for that window. Rendering the
  // children then would show Project A's numbers under Project B's name, which
  // is precisely the confusion this model exists to remove. Hold a skeleton for
  // as long as the two disagree.
  const pathProjectId = projectIdFromPath(pathname);
  const stale = pathProjectId !== null && pathProjectId !== projectId;

  return (
    <div className="flex min-w-0 flex-col">
      <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
        <PageBreadcrumb
          items={[
            { label: projectName, href: rootHref },
            ...breadcrumbForSection(section, projectId),
          ]}
        />
        <ProjectSwitcher projects={projects} projectId={projectId} />
      </div>
      <div className="mt-4 min-w-0 md:mt-5">
        {stale ? (
          <div className="space-y-4" aria-busy="true" data-testid="project-switch-loading">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          // Remounting on projectId discards the previous project's client
          // state, so no banner, form or in-flight flag survives the switch.
          <div key={projectId} className="min-w-0">
            {children}
          </div>
        )}
      </div>
    </div>
  );
}