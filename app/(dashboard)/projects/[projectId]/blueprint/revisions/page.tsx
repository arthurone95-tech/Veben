import { notFound } from "next/navigation";
import { getBlueprintAction } from "@/lib/actions/blueprint";
import { getProjectContext } from "@/lib/utils/project-context";
import { RevisionsPage } from "@/components/blueprint/revisions-page";

/** Dedicated full Revision Log page (docs/15 A2.2), scoped to one project. */
export default async function ProjectBlueprintRevisionsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  const data = await getBlueprintAction(context.projectId);

  return (
    <RevisionsPage
      projectId={context.projectId}
      revisions={data?.revisions ?? []}
    />
  );
}