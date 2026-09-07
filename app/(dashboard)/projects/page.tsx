import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { getProjectsOverviewAction } from "@/lib/actions/projects";
import { ProjectsPage } from "@/components/projects/projects-page";

export default async function ProjectsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; q?: string }>;
}) {
  const { ws, q } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/projects");

  const projects = workspaceId ? await getProjectsOverviewAction(workspaceId) : [];

  return (
    <ProjectsPage
      workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
      workspaceId={workspaceId}
      projects={projects}
      query={q ?? ""}
    />
  );
}