import { notFound } from "next/navigation";
import { getRevisionAction } from "@/lib/actions/blueprint";
import { getProjectContext } from "@/lib/utils/project-context";
import { RevisionDiff } from "@/components/blueprint/revision-diff";

export default async function ProjectBlueprintDiffPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ revision?: string }>;
}) {
  const { projectId } = await params;
  const { revision } = await searchParams;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  // `getRevisionAction` re-checks that the revision belongs to this project, so
  // a revision id from another project resolves to "not found" here.
  const revisionRow = revision ? await getRevisionAction(context.projectId, revision) : null;

  return <RevisionDiff projectId={context.projectId} revisionRow={revisionRow} />;
}