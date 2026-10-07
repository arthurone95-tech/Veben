import { notFound } from "next/navigation";
import { ProjectShell } from "@/components/dashboard/project-shell";
import { getProjectContext } from "@/lib/utils/project-context";

/**
 * The single project-scoped boundary.
 *
 * Access is resolved here, before any child renders, so a project id belonging
 * to another user 404s instead of reaching a page that would then have to defend
 * itself. Every project section inherits the same context and the same
 * switcher from this one layout.
 *
 * Recording the visit is middleware's job, not this layout's: a layout is a
 * render, and only a Server Action, Route Handler, or middleware may write a
 * cookie.
 */
export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  return (
    <ProjectShell
      projectId={context.projectId}
      projectName={context.projectName}
      projects={context.projects}
    >
      {children}
    </ProjectShell>
  );
}