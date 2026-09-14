import { redirect } from "next/navigation";
import { FileTextIcon } from "lucide-react";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { getBlueprintAction } from "@/lib/actions/blueprint";
import { readPersistedProjectCookie } from "@/lib/utils/persisted-project";
import { BlueprintPage } from "@/components/blueprint/blueprint-page";
import { EmptyState } from "@/components/shared/empty-state";

/** Dedicated full-height Blueprint editor (docs/15 §2.1). */
export default async function BlueprintEditorRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId = ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/blueprint/editor");

  if (!workspaceId) {
    return (
      <EmptyState
        icon={<FileTextIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project before editing a Blueprint."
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

  const data = projectId ? await getBlueprintAction(projectId) : null;

  return (
    <BlueprintPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      blueprint={data?.blueprint ?? null}
      revisions={data?.revisions ?? []}
      hasWorkspace={workspaceId !== null}
      workspaceId={workspaceId}
      expanded
      persistBasePath="/blueprint/editor"
    />
  );
}