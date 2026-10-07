import { notFound } from "next/navigation";
import { getBlueprintAction } from "@/lib/actions/blueprint";
import { getProjectContext } from "@/lib/utils/project-context";
import { BlueprintPage } from "@/components/blueprint/blueprint-page";

export default async function ProjectBlueprintPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  const data = await getBlueprintAction(context.projectId);

  return (
    <BlueprintPage
      projectId={context.projectId}
      blueprint={data?.blueprint ?? null}
      revisions={data?.revisions ?? []}
    />
  );
}
