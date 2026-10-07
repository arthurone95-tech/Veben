import { notFound } from "next/navigation";
import { getDriftAction } from "@/lib/actions/sync";
import { getProjectContext } from "@/lib/utils/project-context";
import { DriftDashboard } from "@/components/drift/drift-dashboard";

export default async function ProjectDriftPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  // The layout already authorized this project; this resolves the workspace for
  // Drift's server actions and 404s if the project is not reachable.
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  const drift = await getDriftAction(context.projectId);

  return (
    <DriftDashboard
      // Every client-side effect of the previous project (sync status, banners)
      // is discarded instead of being carried into the newly selected project.
      key={context.projectId}
      projectId={context.projectId}
      drift={drift}
    />
  );
}