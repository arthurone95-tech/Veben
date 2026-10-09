import {
  PROJECT_SECTIONS,
  PROJECT_SUBPAGES,
  WORKSPACE_SUBPAGES,
  projectHref,
  projectIdInPath,
  sectionFromProjectPath,
} from "@/lib/utils/project-paths";

/**
 * The dashboard sidebar, described without icons so it can be reasoned about and
 * tested without a renderer.
 *
 * Project sections appear only while a project is open, and point at the project
 * in the URL. They were previously built from the remembered project and shown on
 * every page, which meant the sidebar offered Blueprint and Drift of a project
 * the user was not looking at, duplicated the project rows on the Projects
 * directory, and repeated again as a grid on the project overview page. The
 * sidebar is now the single place a project's sections are listed.
 */

export type NavGroup = "workspace" | "project" | "connections" | "general";

export interface NavItem {
  label: string;
  href: string;
  group: NavGroup;
  /** The project-section slug this item represents, for active-state matching. */
  section?: string;
  /**
   * The full section path this item represents, for an item nested under another
   * section. `section` holds the first segment, so active matching on its own
   * would light the whole parent section up; this pins the deeper item.
   */
  sectionPath?: string;
  /**
   * True when the item sits inside another item rather than beside it, so it
   * renders indented as a child of the row above it.
   */
  nested?: boolean;
  /**
   * True when the item owns everything beneath its href, so it stays marked
   * while the user is inside that subtree rather than only on the exact page.
   */
  scope?: boolean;
}

/**
 * Pages that live under a project section but are not the section itself, taken
 * from the route module so the sidebar and the breadcrumb cannot disagree about
 * which nested pages exist or what they are called.
 */
const NESTED_PROJECT_ITEMS: readonly {
  sectionPath: string;
  label: string;
  exact?: boolean;
  contextual?: boolean;
}[] = PROJECT_SUBPAGES;

export function buildDashboardNav(
  projectId: string | null,
  /** The section the user is on, so a contextual subpage can appear only there. */
  currentSection?: string | null,
  /** True once the user is anywhere under `/projects`. */
  inProjects = false,
): NavItem[] {
  // Projects is nested under Overview rather than sitting beside it, and only
  // once the user has gone there. The Overview page carries a card that links
  // into it, so nothing is unreachable by hiding the row on the landing page.
  const workspace: NavItem[] = [
    { label: "Overview", href: "/overview", group: "workspace" },
    ...(inProjects
      ? WORKSPACE_SUBPAGES.map((sub) => ({
          label: sub.label,
          href: sub.href,
          group: "workspace" as const,
          nested: sub.nested,
          scope: sub.scope,
        }))
      : []),
  ];

  // The project root is listed as well, so there is a way back to it from inside
  // a project; without it the overview page could only be reached from outside.
  const project: NavItem[] = projectId
    ? PROJECT_SECTIONS.flatMap((section) => {
        const row: NavItem = {
          label: section.label,
          href: projectHref(projectId, section.slug),
          group: "project",
          section: section.slug,
        };
        // A nested page is emitted directly beneath its own section, so the
        // indentation in the sidebar reads as containment and matches the URL.
        const children = NESTED_PROJECT_ITEMS.filter(
          (n) =>
            n.sectionPath.startsWith(`${section.slug}/`) &&
            // A contextual subpage belongs to its parent section's page, so it is
            // withheld until the user is actually on it.
            (!n.contextual || n.sectionPath === currentSection),
        );
        return [
          row,
          ...children.map((nested) => ({
            label: nested.label,
            href: projectHref(projectId, nested.sectionPath),
            group: "project" as const,
            section: nested.sectionPath.split("/")[0],
            sectionPath: nested.sectionPath,
            nested: true,
          })),
        ];
      })
    : [];

  return [
    ...workspace,
    ...project,
    { label: "Connections", href: "/connections", group: "connections" },
  ];
}

export const GENERAL_NAV: NavItem[] = [
  { label: "Upgrade to Pro", href: "/pricing", group: "general" },
  { label: "Settings", href: "/settings", group: "general" },
];

/**
 * Whether a sidebar item is the page you are on.
 *
 * Two things make this less obvious than a string comparison:
 *
 * 1. Project pages live *under* `/projects`, because the project id is the first
 *    path segment. So a plain prefix test makes the workspace "Projects" item
 *    look current on `/projects/p1/drift` and on every other project page, and
 *    the directory link stayed highlighted the whole time the user was inside a
 *    project. A workspace-level item is therefore never current while a project
 *    is open.
 * 2. A section item is matched on the section segment rather than the whole
 *    href, so a nested page such as `/as-built/snapshots` keeps As-Built marked
 *    as current, and so the item for one project does not light up when a
 *    different project is open.
 * 3. A nested item owns the path it names. When a nested page declares
 *    `exact`, its parent section is *not* current while that page is on screen:
 *    the parent's own content is not what the user is looking at, and marking
 *    both rows at once reads as two sections being active.
 */
export function isNavItemActive(pathname: string, item: NavItem): boolean {
  const pathProjectId = projectIdInPath(pathname);

  if (item.group === "workspace" && item.scope) {
    // A scope item owns its whole subtree, so it stays marked while the user is
    // inside one of its projects. Without this, the workspace row would go dark
    // exactly when the user had drilled into something it contains.
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  }

  if (item.group === "project") {
    if (!pathProjectId) return false;
    // The item's href is /projects/<projectId>/<section>.
    if (pathProjectId !== item.href.split("/")[2]) return false;
    const section = sectionFromProjectPath(pathname) ?? "";

    // A nested item matches its own full path, so a sibling page under the same
    // section cannot light it up.
    if (item.sectionPath) return section === item.sectionPath;

    // A section gives way to an `exact` nested child that the user has opened.
    const ownedByNestedChild = NESTED_PROJECT_ITEMS.some(
      (nested) => nested.exact && nested.sectionPath.split("/")[0] === item.section && section === nested.sectionPath,
    );
    if (ownedByNestedChild) return false;

    return section.split("/")[0] === (item.section ?? "");
  }
  if (pathProjectId) return false;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}