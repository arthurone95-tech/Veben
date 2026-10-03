import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getInspectionPageAction,
  listInspectionsAction,
} from "@/lib/actions/inspect";
import { getProjectContext } from "@/lib/utils/project-context";
import { projectHref } from "@/lib/utils/project-paths";
import { InspectPage } from "@/components/inspect/inspect-page";
import { Button } from "@/components/ui/button";

export default async function ProjectInspectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ inspection?: string }>;
}) {
  const { projectId } = await params;
  const { inspection } = await searchParams;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  // `getInspectionPageAction` re-checks that the inspection belongs to this
  // project, so an inspection id from another project resolves to no data.
  //
  // Arriving here with no id is the normal case, not a broken link: the sidebar
  // points at the section, not at a record. Falling back to the most recent
  // inspection means that link opens the section instead of reporting that the
  // inspection could not be found.
  let data = null;
  let emptyReason: "no-inspections" | "missing" = "missing";

  if (inspection) {
    data = await getInspectionPageAction(context.projectId, inspection);
  } else {
    const [latest] = await listInspectionsAction(context.projectId);
    data = latest ? await getInspectionPageAction(context.projectId, latest.id) : null;
    if (!data) emptyReason = "no-inspections";
  }

  return (
    <InspectPage
      data={data}
      emptyReason={emptyReason}
      emptyAction={
        <Button size="sm" variant="outline" render={<Link href={projectHref(context.projectId, "drift")} />}>
          Go to Drift
        </Button>
      }
    />
  );
}