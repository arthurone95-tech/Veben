import { notFound } from "next/navigation";
import { getProjectContext } from "@/lib/utils/project-context";
import { ProjectAsBuiltSection } from "@/components/as-built/project-as-built-section";

export default async function ProjectAsBuiltRecentCommitsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const context = await getProjectContext(projectId);
  if (!context) notFound();

  return <ProjectAsBuiltSection projectId={context.projectId} section="recent-commits" />;
}