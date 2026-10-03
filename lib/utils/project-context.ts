import { cache } from "react";
import { requireUserId } from "@/lib/actions/auth";
import { listProjectsAction } from "@/lib/actions/projects";
import { getProjectWithAccess } from "@/lib/db/access";

export interface ProjectContext {
  projectId: string;
  projectName: string;
  repoUrl: string | null;
  workspaceId: string;
  /** Every project in the same workspace, for the project switcher. */
  projects: { id: string; name: string }[];
}

/**
 * The canonical project context for a project-scoped route.
 *
 * The project id comes from the URL, and access is decided here by
 * `getProjectWithAccess`, which joins the project to a workspace the signed-in
 * user actually owns. A project belonging to someone else resolves to `null`
 * rather than to their data, so a guessed or stale id in a URL cannot widen
 * access. Callers treat `null` as "not found".
 *
 * Wrapped in `cache` so the layout and the page it wraps resolve the project
 * once per request instead of issuing the same queries twice.
 */
export const getProjectContext = cache(
  async (projectId: string): Promise<ProjectContext | null> => {
    const userId = await requireUserId();
    const access = await getProjectWithAccess(userId, projectId);
    if (!access) return null;

    const projects = await listProjectsAction(access.workspaceId);

    return {
      projectId: access.project.id,
      projectName: access.project.name,
      repoUrl: access.project.repoUrl,
      workspaceId: access.workspaceId,
      projects: projects.map((p) => ({ id: p.id, name: p.name })),
    };
  },
);