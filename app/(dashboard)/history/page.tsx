import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getProjectHistoryAction } from "@/lib/actions/history";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";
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
  const persisted = await readPersistedProjectCookie();
  const projectId =
    project && projects.some((p) => p.id === project)
      ? project
      : persisted && projects.some((p) => p.id === persisted)
        ? persisted
        : null;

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