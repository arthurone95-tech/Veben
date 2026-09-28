import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getDriftAction } from "@/lib/actions/sync";
import { resolveProjectId } from "@/lib/utils/persisted-project";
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
  const projectId = await resolveProjectId(project, projects);

  const drift = projectId ? await getDriftAction(projectId) : null;

  return (
    <DriftDashboard
      // Deterministic state reset on project switch: every client-side effect
      // of the previous project (sync status, banners) is discarded instead of
      // being carried into the newly selected project.
      key={projectId ?? "no-project"}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      drift={drift}
      hasWorkspace={workspaceId !== null}
      workspaceId={workspaceId}
    />
  );
}