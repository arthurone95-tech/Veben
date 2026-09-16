import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getProjectHistoryAction } from "@/lib/actions/history";
import { resolveProjectId } from "@/lib/utils/persisted-project";
import { HistoryPage } from "@/components/dashboard/history-page";

export default async function HistoryRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/history");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const projectId = await resolveProjectId(project, projects);

  const history = projectId ? await getProjectHistoryAction(projectId) : [];

  return (
    <HistoryPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      history={history}
      hasWorkspace={workspaceId !== null}
      workspaceId={workspaceId}
    />
  );
}