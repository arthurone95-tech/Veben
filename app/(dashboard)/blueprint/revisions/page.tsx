import { redirect } from "next/navigation";
import { GitCompareIcon } from "lucide-react";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getBlueprintAction } from "@/lib/actions/blueprint";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";
import { RevisionsPage } from "@/components/blueprint/revisions-page";
import { EmptyState } from "@/components/shared/empty-state";

/** Dedicated full Revision Log page (docs/15 §2.2). */
export default async function BlueprintRevisionsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId = ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/blueprint/revisions");

  if (!workspaceId) {
    return (
      <EmptyState
        icon={<GitCompareIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project before browsing Blueprint revisions."
      />
    );
  }

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const persisted = await readPersistedProjectCookie();
  const projectId =
    project && projects.some((p) => p.id === project)
      ? project
      : persisted && projects.some((p) => p.id === persisted)
        ? persisted
        : null;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? null;

  const data = projectId ? await getBlueprintAction(projectId) : null;

  return (
    <RevisionsPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      projectName={projectName}
      revisions={data?.revisions ?? []}
      workspaceId={workspaceId}
    />
  );
}