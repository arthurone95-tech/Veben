import { notFound } from "next/navigation";
import { getProjectOverviewAction } from "@/lib/actions/projects";
import { ProjectOverview } from "@/components/projects/project-overview";

/**
 * The project-level dashboard.
 *
 * The layout has already resolved and access-checked this project, so this page
 * only gathers headline state. Everything shown here is real captured data for
 * this one project; nothing is inferred for a project that was never captured.
 */
export default async function ProjectOverviewRoute({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const overview = await getProjectOverviewAction(projectId);
  // 404 rather than a redirect: a project that is missing and a project that
  // belongs to someone else must be indistinguishable from outside, and a bounce
  // to the directory would imply "try another project" for a URL the user does
  // not have.
  if (!overview) notFound();

  return <ProjectOverview overview={overview} />;
}