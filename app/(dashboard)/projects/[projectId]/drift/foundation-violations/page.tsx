import { notFound } from "next/navigation";
import {
  getFoundationClosedCyclesAction,
  getFoundationViolationsPageAction,
} from "@/lib/actions/foundation";
import { getProjectContext } from "@/lib/utils/project-context";
import { FoundationViolationsPage } from "@/components/foundation/foundation-violations-page";

/** Complete, uncapped list of the selected project's open Foundation
 *  violations, plus the closed breach cycles it has already recorded.
 *  Project identity comes from the URL and access is decided by
 *  `getProjectContext`; both actions re-check access as well. */
export default async function ProjectFoundationViolationsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  // Read together: the page shows open and closed cycles side by side, and a
  // sequential pair of awaits would make one wait on the other.
  const [result, closed] = await Promise.all([
    getFoundationViolationsPageAction(context.projectId),
    getFoundationClosedCyclesAction(context.projectId),
  ]);

  return (
    <FoundationViolationsPage
      projectId={context.projectId}
      projectName={context.projectName}
      result={result}
      closed={closed}
    />
  );
}