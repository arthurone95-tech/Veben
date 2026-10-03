import { getAsBuiltAction, listInspectionsAction } from "@/lib/actions/inspect";
import { AsBuiltSectionContent, type AsBuiltSectionId } from "@/components/as-built/as-built-section-content";

const SECTION_TITLES: Record<AsBuiltSectionId, string> = {
  snapshots: "Snapshots",
  deployments: "Deployments",
  "runtime-errors": "Runtime errors",
  inspections: "Inspections",
  "recent-commits": "Recent Commits",
};

/**
 * Loads and renders one As-Built sub-section for a project.
 *
 * The project id comes from the URL and has already been authorized by the
 * project layout, so the five sub-routes differ only by section slug and share
 * this loader instead of repeating workspace and project resolution.
 *
 * Both reads are issued together because the page shows them side by side; a
 * sequential pair would make the second wait on the first.
 */
export async function ProjectAsBuiltSection({
  projectId,
  section,
}: {
  projectId: string;
  section: AsBuiltSectionId;
}) {
  const [asBuilt, inspections] = await Promise.all([
    getAsBuiltAction(projectId),
    section === "inspections" ? listInspectionsAction(projectId) : Promise.resolve([]),
  ]);

  return (
    <AsBuiltSectionContent
      section={section}
      asBuilt={asBuilt}
      inspections={inspections}
      projectId={projectId}
      title={SECTION_TITLES[section]}
    />
  );
}