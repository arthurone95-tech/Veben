import { describe, expect, it } from "vitest";
import { buildDashboardNav, isNavItemActive } from "@/lib/utils/dashboard-nav";
import { projectIdInPath } from "@/lib/utils/project-paths";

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
 *  from the project the path names. */
function activeLabels(pathname: string): string[] {
  return buildDashboardNav(projectIdInPath(pathname))
    .filter((item) => isNavItemActive(pathname, item))
    .map((item) => item.label);
}

describe("isNavItemActive: workspace items", () => {
  it("marks the project directory current on /projects", () => {
    expect(activeLabels("/projects")).toEqual(["Projects"]);
  });

  it("does not mark the project directory current inside a project", () => {
    for (const pathname of [
      "/projects/p1",
      "/projects/p1/blueprint",
      "/projects/p1/drift",
      "/projects/p1/as-built/runtime-errors",
      "/projects/p1/inspect",
      "/projects/p1/history",
    ]) {
      expect(activeLabels(pathname)).not.toContain("Projects");
    }
  });

  it("keeps workspace items current on workspace pages", () => {
    expect(activeLabels("/overview")).toEqual(["Overview"]);
    expect(activeLabels("/connections")).toEqual(["Connections"]);
  });
});

describe("isNavItemActive: project section items", () => {
  it("marks the section you are on", () => {
    expect(activeLabels("/projects/p1/blueprint")).toEqual(["Blueprint"]);
    expect(activeLabels("/projects/p1/inspect")).toEqual(["Inspect"]);
  });

  it("keeps the section current on its nested sub-pages", () => {
    expect(activeLabels("/projects/p1/as-built")).toEqual(["As-Built"]);
    expect(activeLabels("/projects/p1/as-built/runtime-errors")).toEqual(["As-Built"]);
  });

  it("marks the project root current on the project root", () => {
    expect(activeLabels("/projects/p1")).toEqual(["Project Overview"]);
  });

  it("does not mark the project root current on a section", () => {
    expect(activeLabels("/projects/p1/drift")).not.toContain("Project Overview");
  });

  it("marks nothing when the nav was built for a different project", () => {
    // Structurally impossible now that the shell builds the nav from the path,
    // but this is the case that used to light up the wrong project's page.
    const labels = buildDashboardNav(P1)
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
      buildDashboardNav(P1)
        .filter((i) => i.group === "project")
        .map((i) => i.label),
    ).toEqual(["Project Overview", "Blueprint", "Drift", "As-Built", "Inspect", "History"]);
  });

  it("points every entry at the project named in the URL", () => {
    for (const item of buildDashboardNav(P1).filter((i) => i.group === "project")) {
      expect(item.href.startsWith(`/projects/${P1}`)).toBe(true);
    }
    expect(
      buildDashboardNav(P1).find((i) => i.label === "Project Overview")?.href,
    ).toBe(`/projects/${P1}`);
  });
});