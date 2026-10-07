import { notFound } from "next/navigation";
import { getProjectHistoryAction } from "@/lib/actions/history";
import { getProjectContext } from "@/lib/utils/project-context";
import { HistoryPage } from "@/components/dashboard/history-page";

export default async function ProjectHistoryPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  const history = await getProjectHistoryAction(context.projectId);

  return (
    <HistoryPage projectId={context.projectId} history={history} />
  );
}