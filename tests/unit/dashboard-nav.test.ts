import { describe, expect, it } from "vitest";
import { buildDashboardNav, isNavItemActive } from "@/lib/utils/dashboard-nav";
import { isProjectsPath, projectIdInPath } from "@/lib/utils/project-paths";

/**
 * Sidebar structure and highlighting.
 *
 * Two defects are locked down here. Project pages live under `/projects`, so
 * matching a workspace link by prefix made "Projects" look selected on every
 * page inside a project. And project sections used to be built from the
 * remembered project and shown on workspace pages too, which listed a project
 * the user was not looking at and repeated the rows already on the Projects
 * directory.
 */

const P1 = "p1";

/** Active labels for a pathname, with the nav built the way the shell builds it:
 *  from the project the path names, and including Projects only inside its area. */
function activeLabels(pathname: string): string[] {
  return buildDashboardNav(projectIdInPath(pathname), null, isProjectsPath(pathname))
    .filter((item) => isNavItemActive(pathname, item))
    .map((item) => item.label);
}

describe("isNavItemActive: workspace items", () => {
  it("marks the project directory current on /projects", () => {
    expect(activeLabels("/projects")).toEqual(["Projects"]);
  });

  it("keeps the project directory marked inside a project", () => {
    // Projects is now a scope item: the whole project tree hangs off it, so the
    // row must not go dark the moment the user drills into one.
    for (const pathname of [
      "/projects/p1",
      "/projects/p1/blueprint",
      "/projects/p1/drift",
      "/projects/p1/as-built/runtime-errors",
      "/projects/p1/inspect",
      "/projects/p1/history",
    ]) {
      expect(activeLabels(pathname)).toContain("Projects");
    }
  });

  it("does not mark Projects current outside the projects area", () => {
    for (const pathname of ["/overview", "/connections", "/settings"]) {
      expect(activeLabels(pathname)).not.toContain("Projects");
    }
  });

  it("keeps workspace items current on workspace pages", () => {
    expect(activeLabels("/overview")).toEqual(["Overview"]);
    expect(activeLabels("/connections")).toEqual(["Connections"]);
  });
});

describe("isNavItemActive: project section items", () => {
  /** The project rows only, so these cases assert one section at a time rather
   *  than also catching the workspace "Projects" scope row. */
  function activeSections(pathname: string): string[] {
    return activeLabels(pathname).filter((l) => l !== "Projects");
  }

  it("marks the section you are on", () => {
    expect(activeSections("/projects/p1/blueprint")).toEqual(["Blueprint"]);
    expect(activeSections("/projects/p1/inspect")).toEqual(["Inspect"]);
  });

  it("keeps the section current on its nested sub-pages", () => {
    expect(activeSections("/projects/p1/as-built")).toEqual(["As-Built"]);
    expect(activeSections("/projects/p1/as-built/runtime-errors")).toEqual(["As-Built"]);
  });

  it("marks the project root current on the project root", () => {
    expect(activeSections("/projects/p1")).toEqual(["Overview"]);
  });

  it("does not mark the project root current on a section", () => {
    expect(activeLabels("/projects/p1/drift")).not.toContain("Overview");
  });

  it("marks nothing when the nav was built for a different project", () => {
    // Structurally impossible now that the shell builds the nav from the path,
    // but this is the case that used to light up the wrong project's page.
    const labels = buildDashboardNav(P1, "")
      .filter((item) => isNavItemActive("/projects/other/blueprint", item))
      .map((item) => item.label);
    expect(labels).toEqual([]);
  });
});

describe("buildDashboardNav", () => {
  it("lists no project sections when no project is open", () => {
    // Workspace-level pages: the sidebar must not offer another project's
    // sections alongside the page's own project rows.
    expect(buildDashboardNav(null).filter((i) => i.group === "project")).toEqual([]);
  });

  it("lists the project root and every section when a project is open", () => {
    expect(
      buildDashboardNav(P1, "")
        .filter((i) => i.group === "project" && !i.nested)
        .map((i) => i.label),
    ).toEqual(["Overview", "Blueprint", "Drift", "As-Built", "Inspect", "History"]);
  });

  it("places a nested page directly under its own section", () => {
    // Foundation Violations lives at drift/foundation-violations, so it belongs
    // under Drift rather than after the last section.
    const labels = buildDashboardNav(P1, "drift/foundation-violations")
      .filter((i) => i.group === "project")
      .map((i) => i.label);
    expect(labels).toEqual([
      "Overview",
      "Blueprint",
      "Drift",
      "Foundation Violations",
      "As-Built",
      "Inspect",
      "History",
    ]);
    expect(labels.indexOf("Foundation Violations")).toBe(labels.indexOf("Drift") + 1);
  });

  it("withholds a contextual subpage until the user is on it", () => {
    // It is reachable from the Drift dashboard's own card, so a permanent sidebar
    // row advertised a destination that was one click away and competed with its
    // parent section for attention.
    const labelsFor = (section: string) =>
      buildDashboardNav(P1, section)
        .filter((i) => i.group === "project")
        .map((i) => i.label);

    expect(labelsFor("drift")).not.toContain("Foundation Violations");
    expect(labelsFor("as-built")).not.toContain("Foundation Violations");
    expect(labelsFor("")).not.toContain("Foundation Violations");
    expect(labelsFor("drift/foundation-violations")).toContain("Foundation Violations");
  });

  it("names the project root plainly, so the two overviews read as different pages", () => {
    // The workspace row and the project row are both legitimately "Overview"; they
    // are separated by their group, which is why the item no longer repeats the
    // word "Project" as well.
    const projectLabels = buildDashboardNav(P1, "")
      .filter((i) => i.group === "project")
      .map((i) => i.label);
    expect(projectLabels[0]).toBe("Overview");
    expect(projectLabels).not.toContain("Project Overview");
  });

  it("nests Projects under Overview, and only inside the projects area", () => {
    const workspaceLabels = (inProjects: boolean) =>
      buildDashboardNav(null, null, inProjects)
        .filter((i) => i.group === "workspace")
        .map((i) => i.label);

    // Overview is the landing page and carries a card that leads to Projects, so
    // hiding the row there costs nothing and leaves the landing page uncrowded.
    expect(workspaceLabels(false)).toEqual(["Overview"]);

    const inProjects = buildDashboardNav(P1, "", true).filter((i) => i.group === "workspace");
    expect(inProjects.map((i) => i.label)).toEqual(["Overview", "Projects"]);
    const projects = inProjects.find((i) => i.href === "/projects");
    expect(projects?.nested).toBe(true);
    // It nests under Overview, so it is not a sibling of it.
    expect(inProjects.indexOf(projects!)).toBe(inProjects.length - 1);
  });

  it("keeps Projects marked while the user is inside one of its projects", () => {
    const items = buildDashboardNav(P1, "", true);
    const projects = items.find((i) => i.href === "/projects")!;

    // A scope item owns its subtree, so the workspace row does not go dark
    // exactly when the user has drilled into something it contains.
    expect(isNavItemActive("/projects", projects)).toBe(true);
    expect(isNavItemActive(`/projects/${P1}`, projects)).toBe(true);
    expect(isNavItemActive(`/projects/${P1}/drift`, projects)).toBe(true);
    expect(isNavItemActive("/overview", projects)).toBe(false);
  });

  it("marks a nested item and lets its parent section give way", () => {
    const items = buildDashboardNav(P1, "drift/foundation-violations").filter(
      (i) => i.group === "project",
    );
    const nested = items.find((i) => i.sectionPath === "drift/foundation-violations");
    expect(nested?.nested).toBe(true);
    expect(nested?.href).toBe(`/projects/${P1}/drift/foundation-violations`);

    const onNestedPage = `/projects/${P1}/drift/foundation-violations`;
    expect(isNavItemActive(onNestedPage, nested!)).toBe(true);
    // Drift is not current while its nested page is open, so the sidebar never
    // shows two active rows.
    expect(
      isNavItemActive(onNestedPage, items.find((i) => i.section === "drift")!),
    ).toBe(false);
    // ...and Drift is current on its own page, with the nested row not lit.
    expect(isNavItemActive(`/projects/${P1}/drift`, items.find((i) => i.section === "drift")!)).toBe(
      true,
    );
    expect(
      isNavItemActive(`/projects/${P1}/drift`, nested!),
    ).toBe(false);
  });

  it("points every entry at the project named in the URL", () => {
    for (const item of buildDashboardNav(P1, "").filter((i) => i.group === "project")) {
      expect(item.href.startsWith(`/projects/${P1}`)).toBe(true);
    }
    expect(
      buildDashboardNav(P1, "").find((i) => i.section === "")?.href,
    ).toBe(`/projects/${P1}`);
  });
});