import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getDriftAction } from "@/lib/actions/sync";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";
import { DriftDashboard } from "@/components/drift/drift-dashboard";

export default async function DriftRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/drift");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const persisted = await readPersistedProjectCookie();
  const projectId =
    project && projects.some((p) => p.id === project)
      ? project
      : persisted && projects.some((p) => p.id === persisted)
        ? persisted
        : null;

  const drift = projectId ? await getDriftAction(projectId) : null;

  return (
    <DriftDashboard
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      drift={drift}
      hasWorkspace={workspaceId !== null}
      workspaceId={workspaceId}
    />
  );
}