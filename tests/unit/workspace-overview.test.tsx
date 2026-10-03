import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  WorkspaceOverview,
  type WorkspaceOverviewData,
} from "@/components/dashboard/workspace-overview";

function data(overrides: Partial<WorkspaceOverviewData> = {}): WorkspaceOverviewData {
  return {
    workspaceName: "Personal",
    items: [
      {
        id: "p1",
        name: "Acme",
        blueprintVersion: 3,
        isLocked: true,
        latestScore: 0.62,
        latestBand: "major",
        latestAt: new Date().toISOString(),
        openViolations: 2,
      },
      {
        id: "p2",
        name: "Globex",
        blueprintVersion: null,
        isLocked: false,
        latestScore: null,
        latestBand: null,
        latestAt: null,
        openViolations: 0,
      },
    ],
    totals: {
      projectCount: 2,
      lockedBlueprintCount: 1,
      openViolationCount: 2,
      worstBand: "major",
      lastCapturedAt: new Date().toISOString(),
    },
    ...overrides,
  };
}

describe("WorkspaceOverview", () => {
  it("links each project to its own project-scoped overview, not to a section", () => {
    render(<WorkspaceOverview data={data()} />);

    const acme = screen.getByRole("link", { name: "Acme" });
    expect(acme).toHaveAttribute("href", "/projects/p1");
    expect(screen.getByRole("link", { name: "Globex" })).toHaveAttribute("href", "/projects/p2");
  });

  it("shows workspace totals rather than a single project's numbers", () => {
    render(<WorkspaceOverview data={data()} />);

    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByText("Personal · every project in this workspace")).toBeInTheDocument();
    expect(screen.getByTestId("project-count")).toHaveTextContent("2");
    expect(screen.getByTestId("open-violation-count")).toHaveTextContent("2");
  });

  it("does not present a project as the workspace's own drift", () => {
    render(<WorkspaceOverview data={data()} />);

    // The aggregate is labelled as an aggregate, and a project with no captures
    // says so rather than inheriting another project's score.
    expect(screen.getByText("Worst current drift")).toBeInTheDocument();
    expect(screen.getByText("No drift data")).toBeInTheDocument();
    expect(screen.getByText("Never captured")).toBeInTheDocument();
  });

  it("directs a workspace with no projects to the project directory", () => {
    render(
      <WorkspaceOverview
        data={{
          workspaceName: "Personal",
          items: [],
          totals: {
            projectCount: 0,
            lockedBlueprintCount: 0,
            openViolationCount: 0,
            worstBand: null,
            lastCapturedAt: null,
          },
        }}
      />,
    );

    expect(screen.getByText("No projects yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create a project/i })).toHaveAttribute(
      "href",
      "/projects",
    );
  });
});