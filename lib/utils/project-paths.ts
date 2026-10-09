/**
 * Project-scoped route shapes.
 *
 * A project's identity lives in the URL path (`/projects/<projectId>/<section>`),
 * so this module is the single place that knows how those paths are built. It is
 * deliberately free of server imports so client components can use it too.
 */

/** Canonical project sections, in sidebar order. An empty slug is Project Overview. */
export const PROJECT_SECTIONS = [
  // "Overview", not "Project Overview": the group it sits in already says which
  // project. Labelling both the group and the item with "Project" is what made
  // two unrelated rows ("Overview" and "Project Overview") read as the same page.
  { slug: "", label: "Overview" },
  { slug: "blueprint", label: "Blueprint" },
  { slug: "drift", label: "Drift" },
  { slug: "as-built", label: "As-Built" },
  { slug: "inspect", label: "Inspect" },
  { slug: "history", label: "History" },
] as const;

/**
 * Workspace-level pages that live *under* another workspace page.
 *
 * `Projects` is the only one, and it is a subpage of Overview rather than a
 * sibling of it: Overview is the workspace's landing page and Projects is where
 * that workspace's projects are managed, so nesting it says the relationship
 * instead of leaving two equal-looking rows. It appears only once the user is in
 * the projects area - the Overview card that leads there is the way in.
 *
 * `scope: true` keeps it marked while the user is inside one of its projects,
 * because the whole project tree hangs off it. The ordinary workspace rule
 * deliberately un-marks a workspace row inside a project; this is the exception.
 */
export const WORKSPACE_SUBPAGES = [
  { href: "/projects", label: "Projects", nested: true, scope: true },
] as const;

/**
 * Project pages that live *inside* a section rather than beside it.
 *
 * These are listed in the sidebar indented under their parent section and named
 * as their own crumb, because the URL already nests them and the navigation
 * should say so. `exact` means the parent section gives up its active state
 * while the nested page is open, so the sidebar never shows two current rows.
 *
 * `contextual`: this row is a child of Drift but is also reachable from the
 * Drift dashboard's own "View all violations" card. Showing it permanently in
 * the sidebar therefore advertised a page that was one click away and had no
 * business competing with its parent section for the same attention. It appears
 * only while the user is on it, where it reads as "you are here" rather than
 * as another destination.
 */
export const PROJECT_SUBPAGES = [
  { sectionPath: "drift/foundation-violations", label: "Foundation Violations", exact: true, contextual: true },
] as const;

/** Canonical URL for a project, optionally on one of its sections. */
export function projectHref(projectId: string, section?: string | null): string {
  return section ? `/projects/${projectId}/${section}` : `/projects/${projectId}`;
}

/**
 * Swap the project segment of a project-scoped pathname, preserving every other
 * segment.
 *
 * This is what makes switching project keep the user on the same section:
 * `/projects/a/drift` becomes `/projects/b/drift`. The section is never touched,
 * so no page needs its own copy of the "where do I return to" path.
 *
 * Returns the input unchanged when the path is not project-scoped, so a caller
 * on a workspace-level page cannot accidentally fabricate a project URL.
 */
export function withProjectInPath(pathname: string, projectId: string): string {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "projects" || parts.length < 2) return pathname;
  parts[1] = projectId;
  return `/${parts.join("/")}`;
}

/** The section segment of a project-scoped pathname ("" for Project Overview). */
export function sectionFromProjectPath(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "projects" || parts.length < 2) return null;
  return parts.slice(2).join("/");
}

/** True when the pathname is the project directory (`/projects`) or below. */
export function isProjectsPath(pathname: string): boolean {
  return pathname === "/projects" || pathname.startsWith("/projects/");
}

/**
 * The project a project-scoped pathname names, else null.
 *
 * `null` for `/projects` itself, which is the directory rather than any one
 * project. The id is returned exactly as it appears in the path and is not
 * validated here: callers decide whether to trust it (the project layout checks
 * access) or merely record it (middleware remembers a preference).
 */
export function projectIdInPath(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "projects" || parts.length < 2) return null;
  return parts[1];
}

/**
 * Section-first routes that predate project-scoped URLs, mapped to the section
 * they now live under.
 *
 * `/drift/inspect` is the one that is not mechanical: Inspect is a sibling of
 * Drift in the current sidebar, so it becomes `/projects/<id>/inspect` rather
 * than nesting under `drift`.
 */
const LEGACY_SECTION_MAP: Record<string, string> = {
  "/blueprint": "blueprint",
  "/blueprint/editor": "blueprint/editor",
  "/blueprint/diff": "blueprint/diff",
  "/blueprint/revisions": "blueprint/revisions",
  "/drift": "drift",
  "/drift/foundation-violations": "drift/foundation-violations",
  "/drift/inspect": "inspect",
  "/as-built": "as-built",
  "/as-built/snapshots": "as-built/snapshots",
  "/as-built/deployments": "as-built/deployments",
  "/as-built/runtime-errors": "as-built/runtime-errors",
  "/history": "history",
};

/** The legacy section routes that carry a project, for redirect routing. */
export const LEGACY_PROJECT_ROUTES = Object.keys(LEGACY_SECTION_MAP);

/** Where a legacy section-first path should send a project-scoped visitor. */
export function legacyProjectHref(pathname: string, projectId: string): string | null {
  const section = LEGACY_SECTION_MAP[pathname];
  return section ? projectHref(projectId, section) : null;
}