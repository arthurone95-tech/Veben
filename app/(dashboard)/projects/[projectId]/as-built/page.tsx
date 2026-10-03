import { notFound } from "next/navigation";
import { getAsBuiltAction, listInspectionsAction } from "@/lib/actions/inspect";
import { getProjectContext } from "@/lib/utils/project-context";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

export default async function ProjectAsBuiltPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  const asBuilt = await getAsBuiltAction(context.projectId);
  const inspections = await listInspectionsAction(context.projectId);

  return (
    <AsBuiltDashboard
      projectId={context.projectId}
      asBuilt={asBuilt}
      inspections={inspections}
    />
  );
}