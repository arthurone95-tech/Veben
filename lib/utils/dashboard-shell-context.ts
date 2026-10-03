import { cache } from "react";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { readDefaultProjectCookie, readPersistedProjectCookie } from "@/lib/utils/persisted-project";

export interface DashboardShellContext {
  workspaceId: string | null;
  /** Last project the user worked in, validated against their own projects. */
  activeProjectId: string | null;
  activeProjectName: string | null;
  projects: { id: string; name: string }[];
}

/**
 * The workspace and remembered project for the dashboard shell.
 *
 * This exists so the sidebar can keep showing the user's project sections on a
 * workspace-level page such as Overview. It is a **preference**, resolved once per
 * request and validated against the projects the signed-in user owns, and it is
 * never used to authorize a project-scoped page: those take their id from the
 * URL and re-check access themselves.
 */
export const getDashboardShellContext = cache(async (): Promise<DashboardShellContext> => {
  const workspaces = await listWorkspacesAction();
  const workspaceId = workspaces[0]?.id ?? null;
  if (!workspaceId) {
    return {
      workspaceId: null,
      activeProjectId: null,
      activeProjectName: null,
      projects: [],
    };
  }

  const rows = await listProjectsAction(workspaceId);
  const projects = rows.map((p) => ({ id: p.id, name: p.name }));

  // Same preference order the old query-parameter resolver used, but validated
  // against real projects, so a stale or foreign id is ignored rather than
  // rendered as a section that would 404.
  const candidates = [await readPersistedProjectCookie(), await readDefaultProjectCookie()];
  const active = candidates.find((id) => !!id && projects.some((p) => p.id === id)) ?? null;

  return {
    workspaceId,
    activeProjectId: active,
    activeProjectName: projects.find((p) => p.id === active)?.name ?? null,
    projects,
  };
});