import { redirect } from "next/navigation";
import { getAsBuiltAction } from "@/lib/actions/inspect";
import { resolveWorkspaceProject } from "../_resolve-workspace-project";
import { AsBuiltSectionPage } from "@/components/as-built/as-built-section-page";
import { AsBuiltSectionContent } from "@/components/as-built/as-built-section-content";

export default async function RuntimeErrorsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { workspaces, workspaceId, projects, projectId, projectName } =
    await resolveWorkspaceProject(await searchParams);
  if (workspaces.length > 0 && !workspaceId) redirect("/as-built/runtime-errors");

  const asBuilt = projectId ? await getAsBuiltAction(projectId) : null;

  return (
    <AsBuiltSectionPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      projectName={projectName}
      workspaceId={workspaceId}
      sectionLabel="Runtime errors"
      sectionPath="/as-built/runtime-errors"
    >
      {projectId ? (
        <AsBuiltSectionContent section="runtime-errors" asBuilt={asBuilt} inspections={[]} projectId={projectId} />
      ) : null}
    </AsBuiltSectionPage>
  );
}