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
 */
export default async function OverviewRoute() {
  const workspaces = await listWorkspacesAction();
  const workspaceId = workspaces[0]?.id ?? null;
  if (!workspaceId) redirect("/projects");

  const data = await getWorkspaceOverviewAction(workspaceId);
  if (!data) redirect("/projects");

  return <WorkspaceOverview data={data} />;
}