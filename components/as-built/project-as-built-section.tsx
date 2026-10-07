import { getAsBuiltAction } from "@/lib/actions/inspect";
import { AsBuiltSectionContent, type AsBuiltSectionId } from "@/components/as-built/as-built-section-content";

const SECTION_TITLES: Record<AsBuiltSectionId, string> = {
  snapshots: "Snapshots",
  deployments: "Deployments",
  "runtime-errors": "Runtime errors",
};

/**
 * Loads and renders one As-Built sub-section for a project.
 *
 * The project id comes from the URL and has already been authorized by the
 * project layout, so the three sub-routes differ only by section slug and share
 * this loader instead of repeating workspace and project resolution.
 */
export async function ProjectAsBuiltSection({
  projectId,
  section,
}: {
  projectId: string;
  section: AsBuiltSectionId;
}) {
  const asBuilt = await getAsBuiltAction(projectId);

  return (
    <AsBuiltSectionContent
      section={section}
      asBuilt={asBuilt}
      projectId={projectId}
      title={SECTION_TITLES[section]}
    />
  );
}