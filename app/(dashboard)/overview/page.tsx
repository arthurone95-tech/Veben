import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { getWorkspaceOverviewAction } from "@/lib/actions/projects";
import { WorkspaceOverview } from "@/components/dashboard/workspace-overview";

/**
 * The signed-in landing page: workspace-level, never project-level.
 *
 * A user with no workspace yet is sent to the project directory to create one,
 * because there is nothing to summarise and the directory is where creation
 * lives.
 *
 * The workspace comes from `?ws=`, validated against the workspaces the user
 * actually owns, exactly as `/projects` and `/connections` already do. Reading
 * `workspaces[0]` instead meant the sidebar could be switched to workspace B
 * while this page kept rendering workspace A: the switcher moved the URL and
 * the page ignored it.
 */
export default async function OverviewRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string }>;
}) {
  const { ws } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (!workspaceId) redirect("/projects");

  const data = await getWorkspaceOverviewAction(workspaceId);
  if (!data) redirect("/projects");

  return <WorkspaceOverview data={data} />;
}