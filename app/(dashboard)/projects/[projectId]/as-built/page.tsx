import { notFound } from "next/navigation";
import { getAsBuiltAction } from "@/lib/actions/inspect";
import { getProjectContext } from "@/lib/utils/project-context";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

export default async function ProjectAsBuiltPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ inspectionRef?: string }>;
}) {
  const { projectId } = await params;
  const { inspectionRef } = await searchParams;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  // `inspectionRef` is an explicit, request-scoped source selection (docs/14
  // #104). Absent it, the page reads canonical production state only.
  const asBuilt = await getAsBuiltAction(context.projectId, { inspectionRef: inspectionRef ?? null });

  return <AsBuiltDashboard projectId={context.projectId} asBuilt={asBuilt} />;
}