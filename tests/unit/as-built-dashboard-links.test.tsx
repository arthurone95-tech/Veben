import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/lib/actions/inspect", () => ({ captureAsBuiltAction: vi.fn() }));

const SNAPSHOT = {
  id: "snap-1",
  commitSha: "abc1234",
  capturedAt: "2026-09-20T10:00:00.000Z",
  deployed: false,
  state: "manual",
  environment: null,
  url: null,
  deployedAt: null,
  deviation: 0.1,
  deviationId: "dev-1",
  band: "minor" as const,
};

const EMPTY_AS_BUILT = {
  capture: null,
  snapshots: [],
  commits: [],
  deployments: [],
  errorGroups: [],
  runtimeErrors: [],
  foundationBreaches: 2,
};

function renderDashboard(
  overrides: Record<string, unknown> = {},
  asBuilt: Record<string, unknown> = EMPTY_AS_BUILT,
) {
  return render(
    <AsBuiltDashboard
      projectId="p1"
      asBuilt={asBuilt as never}
      inspections={[]}
      {...overrides}
    />,
  );
}

describe("AsBuiltDashboard project-scoped links", () => {
  it("links to Drift under the same project", () => {
    renderDashboard();

    // The project in the path decides the workspace, so no workspace or project
    // query parameter is needed for the link to resolve correctly.
    const link = screen.getByRole("link", { name: /see Drift/i });
    expect(link.getAttribute("href")).toBe("/projects/p1/drift");
  });

  it("keeps the project in every sub-section link", () => {
    renderDashboard({}, { ...EMPTY_AS_BUILT, snapshots: [SNAPSHOT] });

    const hrefs = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    const expandHrefs = hrefs.filter(
      (href) => typeof href === "string" && href.includes("/as-built/"),
    );

    expect(expandHrefs.length).toBeGreaterThan(0);
    for (const href of expandHrefs) {
      expect(href).toMatch(/^\/projects\/p1\/as-built\//);
      // No workspace or project query parameter can fall out of step with the path.
      expect(href).not.toContain("?");
    }
  });

  it("builds sub-section links from the URL project, not from a query parameter", () => {
    renderDashboard({ projectId: "p9" }, { ...EMPTY_AS_BUILT, snapshots: [SNAPSHOT] });

    const hrefs = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/projects/p9/as-built/snapshots");
  });
});