import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import {
  getFoundationClosedCyclesAction,
  getFoundationViolationsPageAction,
} from "@/lib/actions/foundation";
import { FoundationViolationsPage } from "@/components/foundation/foundation-violations-page";

/** Complete, uncapped list of the selected project's open Foundation
 *  violations, plus the closed breach cycles it has already recorded.
 *  `project` is validated against the workspace's own projects, so pointing
 *  this route at another project's id resolves to no project at all rather than
 *  to someone else's data; both actions re-check access as well. */
export default async function FoundationViolationsRoute({
  searchParams,
}: {
  searchParams: Promise<{ ws?: string; project?: string }>;
}) {
  const { ws, project } = await searchParams;
  const workspaces = await listWorkspacesAction();
  const workspaceId =
    ws && workspaces.some((w) => w.id === ws) ? ws : (workspaces[0]?.id ?? null);
  if (workspaces.length > 0 && !workspaceId) redirect("/drift/foundation-violations");

  const projects = workspaceId ? await listProjectsAction(workspaceId) : [];
  const projectId = project && projects.some((p) => p.id === project) ? project : null;
  const projectName = projects.find((p) => p.id === projectId)?.name ?? null;
  // Read together: the page shows open and closed cycles side by side, and a
  // sequential pair of awaits would make one wait on the other.
  const [result, closed] = projectId
    ? await Promise.all([
        getFoundationViolationsPageAction(projectId),
        getFoundationClosedCyclesAction(projectId),
      ])
    : [null, null];

  return (
    <FoundationViolationsPage
      key={projectId ?? "no-project"}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      projectId={projectId}
      workspaceId={workspaceId}
      projectName={projectName}
      result={result}
      closed={closed}
    />
  );
}
