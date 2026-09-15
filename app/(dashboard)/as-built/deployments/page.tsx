import { redirect } from "next/navigation";
import { getAsBuiltAction } from "@/lib/actions/inspect";
import { resolveWorkspaceProject } from "../_resolve-workspace-project";
import { AsBuiltSectionPage } from "@/components/as-built/as-built-section-page";
import { AsBuiltSectionContent } from "@/components/as-built/as-built-section-content";

export default async function DeploymentsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { workspaces, workspaceId, projects, projectId } =
    await resolveWorkspaceProject(await searchParams);
  if (workspaces.length > 0 && !workspaceId) redirect("/as-built/deployments");

  const asBuilt = projectId ? await getAsBuiltAction(projectId) : null;

  return (
    <AsBuiltSectionPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      workspaceId={workspaceId}
      sectionLabel="Deployments"
      sectionPath="/as-built/deployments"
    >
      {projectId ? (
        <AsBuiltSectionContent
          section="deployments"
          asBuilt={asBuilt}
          inspections={[]}
          projectId={projectId}
          title="Deployments"
        />
      ) : null}
    </AsBuiltSectionPage>
  );
}