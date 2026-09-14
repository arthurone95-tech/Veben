import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";

/** Shared ws/project resolution for the As-Built section routes, including
 *  fast project restoration from the persisted-project cookie. */
export async function resolveWorkspaceProject(searchParams: { ws?: string; project?: string }) {
  const { ws, project } = searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId = ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const persisted = await readPersistedProjectCookie();
  const projectId =
    project && projects.some((p) => p.id === project)
      ? project
      : persisted && projects.some((p) => p.id === persisted)
        ? persisted
        : null;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? null;
  return { workspaces, workspaceId, projects, projectId, projectName };
}