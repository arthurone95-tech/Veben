import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getInspectionPageAction } from "@/lib/actions/inspect";
import { InspectPage } from "@/components/inspect/inspect-page";

export default async function InspectRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string; inspection?: string }>;
}) {
  const { ws, project, inspection } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/drift/inspect");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const projectId = project && projects.some((p) => p.id === project) ? project : null;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? null;
  const data = projectId && inspection ? await getInspectionPageAction(projectId, inspection) : null;

  return (
    <InspectPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      projectName={projectName}
      data={data}
      workspaceId={workspaceId}
    />
  );
}