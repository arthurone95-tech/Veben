import { cache } from "react";
import { listWorkspacesAction } from "@/lib/actions/workspaces";

export interface DashboardShellContext {
  workspaceId: string | null;
}

/**
 * The workspace for the dashboard shell.
 *
 * The shell deliberately resolves nothing about projects: which project is open
 * comes from the URL on a project-scoped page, and the project-scoped layout
 * owns the switcher. An earlier version also resolved a remembered project and
 * its list here so the sidebar could repeat the switcher on workspace-level
 * pages. That cost a project query and two cookie reads on every dashboard
 * request, and made the sidebar's markup depend on the pathname (docs/14).
 *
 * This is a server-render fallback for the switcher only. The authoritative
 * selection is the `?ws=` in the URL, which `AppShell` reads and validates on
 * the client; this value covers the render before that resolves. It must not
 * become the thing the page content is chosen from, or the switcher and the page
 * beneath it can name different workspaces.
 */
export const getDashboardShellContext = cache(async (): Promise<DashboardShellContext> => {
  const workspaces = await listWorkspacesAction();
  return { workspaceId: workspaces[0]?.id ?? null };
});
