import { describe, expect, it } from "vitest";
import {
  isProjectsPath,
  legacyProjectHref,
  PROJECT_SECTIONS,
  projectHref,
  projectIdInPath,
  sectionFromProjectPath,
  withProjectInPath,
} from "@/lib/utils/project-paths";

describe("projectHref", () => {
  it("builds the project root", () => {
    expect(projectHref("p1")).toBe("/projects/p1");
  });

  it("builds a section under the project", () => {
    expect(projectHref("p1", "drift")).toBe("/projects/p1/drift");
  });

  it("builds a nested sub-section", () => {
    expect(projectHref("p1", "as-built/snapshots")).toBe("/projects/p1/as-built/snapshots");
  });
});

describe("projectIdInPath", () => {
  it("reads the project out of a project-scoped path", () => {
    expect(projectIdInPath("/projects/p1")).toBe("p1");
    expect(projectIdInPath("/projects/p1/drift")).toBe("p1");
    expect(projectIdInPath("/projects/p1/as-built/runtime-errors")).toBe("p1");
  });

  it("returns null for the directory and for non-project paths", () => {
    expect(projectIdInPath("/projects")).toBeNull();
    expect(projectIdInPath("/overview")).toBeNull();
    expect(projectIdInPath("/")).toBeNull();
  });
});

describe("withProjectInPath", () => {
  it("keeps the section when the project changes", () => {
    expect(withProjectInPath("/projects/p1/drift", "p2")).toBe("/projects/p2/drift");
  });

  it("keeps nested sub-sections", () => {
    expect(withProjectInPath("/projects/p1/as-built/snapshots", "p2")).toBe(
      "/projects/p2/as-built/snapshots",
    );
  });

  it("treats the project root as a section of its own", () => {
    expect(withProjectInPath("/projects/p1", "p2")).toBe("/projects/p2");
  });

  it("leaves a workspace-level path untouched", () => {
    expect(withProjectInPath("/projects", "p2")).toBe("/projects");
    expect(withProjectInPath("/overview", "p2")).toBe("/overview");
  });
});

describe("sectionFromProjectPath", () => {
  it("returns an empty section for the project root", () => {
    expect(sectionFromProjectPath("/projects/p1")).toBe("");
  });

  it("returns the section", () => {
    expect(sectionFromProjectPath("/projects/p1/drift")).toBe("drift");
  });

  it("returns nested sections", () => {
    expect(sectionFromProjectPath("/projects/p1/blueprint/diff")).toBe("blueprint/diff");
  });

  it("returns null for a workspace-level path", () => {
    expect(sectionFromProjectPath("/projects")).toBeNull();
    expect(sectionFromProjectPath("/overview")).toBeNull();
  });
});

describe("isProjectsPath", () => {
  it("matches the directory and everything below it", () => {
    expect(isProjectsPath("/projects")).toBe(true);
    expect(isProjectsPath("/projects/p1")).toBe(true);
    expect(isProjectsPath("/projects/p1/drift")).toBe(true);
  });

  it("does not match unrelated paths", () => {
    expect(isProjectsPath("/overview")).toBe(false);
    expect(isProjectsPath("/projectsomething")).toBe(false);
  });
});

describe("legacyProjectHref", () => {
  it("maps a section-first path to the project-scoped equivalent", () => {
    expect(legacyProjectHref("/drift", "p1")).toBe("/projects/p1/drift");
    expect(legacyProjectHref("/history", "p1")).toBe("/projects/p1/history");
  });

  it("moves Inspect out from under Drift, where it now sits beside it", () => {
    expect(legacyProjectHref("/drift/inspect", "p1")).toBe("/projects/p1/inspect");
  });

  it("keeps Foundation violations under Drift", () => {
    expect(legacyProjectHref("/drift/foundation-violations", "p1")).toBe(
      "/projects/p1/drift/foundation-violations",
    );
  });

  it("keeps Blueprint sub-pages nested", () => {
    expect(legacyProjectHref("/blueprint/diff", "p1")).toBe("/projects/p1/blueprint/diff");
  });

  it("returns null for a path with no mapping", () => {
    expect(legacyProjectHref("/unknown", "p1")).toBeNull();
  });
});

describe("PROJECT_SECTIONS", () => {
  it("leads with Project Overview so the empty slug is the project root", () => {
    expect(PROJECT_SECTIONS[0].slug).toBe("");
  });

  it("treats Inspect as a top-level section, not a child of Drift", () => {
    const slugs = PROJECT_SECTIONS.map((s) => s.slug);
    expect(slugs).toContain("drift");
    expect(slugs).toContain("inspect");
    // No nested slug starts with "drift/", so Inspect cannot have been absorbed
    // into Drift the way it used to be under /drift/inspect.
    expect(slugs.some((slug) => slug.startsWith("drift/"))).toBe(false);
  });

  it("orders the sections the way the sidebar presents them", () => {
    expect(PROJECT_SECTIONS.map((s) => s.slug)).toEqual([
      "",
      "blueprint",
      "drift",
      "as-built",
      "inspect",
      "history",
    ]);
  });
});