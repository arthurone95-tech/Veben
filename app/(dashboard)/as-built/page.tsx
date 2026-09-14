import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getAsBuiltAction, listInspectionsAction } from "@/lib/actions/inspect";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

export default async function AsBuiltRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId = ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/as-built");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const persisted = await readPersistedProjectCookie();
  const projectId =
    project && projects.some((p) => p.id === project)
      ? project
      : persisted && projects.some((p) => p.id === persisted)
        ? persisted
        : null;

  const asBuilt = projectId ? await getAsBuiltAction(projectId) : null;
  const inspections = projectId ? await listInspectionsAction(projectId) : [];

  return (
    <AsBuiltDashboard
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      asBuilt={asBuilt}
      inspections={inspections}
      hasWorkspace={workspaceId !== null}
      workspaceId={workspaceId}
    />
  );
}