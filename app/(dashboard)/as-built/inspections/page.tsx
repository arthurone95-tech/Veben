import { redirect } from "next/navigation";
import { getAsBuiltAction, listInspectionsAction } from "@/lib/actions/inspect";
import { resolveWorkspaceProject } from "../_resolve-workspace-project";
import { AsBuiltSectionPage } from "@/components/as-built/as-built-section-page";
import { AsBuiltSectionContent } from "@/components/as-built/as-built-section-content";

export default async function InspectionsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { workspaces, workspaceId, projects, projectId, projectName } =
    await resolveWorkspaceProject(await searchParams);
  if (workspaces.length > 0 && !workspaceId) redirect("/as-built/inspections");

  const [asBuilt, inspections] = await Promise.all([
    projectId ? getAsBuiltAction(projectId) : Promise.resolve(null),
    projectId ? listInspectionsAction(projectId) : Promise.resolve([]),
  ]);

  return (
    <AsBuiltSectionPage
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      projectName={projectName}
      workspaceId={workspaceId}
      sectionLabel="Inspections"
      sectionPath="/as-built/inspections"
    >
      {projectId ? (
        <AsBuiltSectionContent
          section="inspections"
          asBuilt={asBuilt}
          inspections={inspections}
          projectId={projectId}
        />
      ) : null}
    </AsBuiltSectionPage>
  );
}