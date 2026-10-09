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
      worstProjectId: "p1",
      worstProjectName: "Acme",
      lastCapturedAt: new Date().toISOString(),
    },
    ...overrides,
  };
}

describe("WorkspaceOverview", () => {
  it("leads to the project list with one card instead of repeating the project list", () => {
    render(<WorkspaceOverview data={data()} />);

    // The per-project rows live on the Projects page. Rendering them here as
    // well meant the workspace landing page and the directory were two
    // renderings of the same list.
    expect(screen.queryByRole("link", { name: "Acme" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Globex" })).not.toBeInTheDocument();

    const card = screen.getByTestId("projects-card");
    expect(card).toHaveAttribute("href", "/projects");
    expect(card).toHaveTextContent("Projects");
    expect(card).toHaveTextContent("2 projects in this workspace");
  });

  it("puts Projects first, so the page leads with the thing it is about", () => {
    render(<WorkspaceOverview data={data()} />);

    // "Projects" appeared twice - once as a tile and once as the card - which
    // read as two sections about the same thing. It now leads, exactly once.
    expect(screen.getAllByText(/^Projects/)).toHaveLength(1);

    // Document order is what the reader sees, so it is what is asserted:
    // Projects card, then Blueprints, Foundation breaches, worst drift.
    const ordered = [
      screen.getByTestId("projects-card"),
      screen.getByText("Blueprints"),
      screen.getByText("Open Foundation breaches"),
      screen.getByText("Worst current drift"),
    ];
    for (let i = 1; i < ordered.length; i++) {
      expect(
        ordered[i].compareDocumentPosition(ordered[i - 1]) &
          Node.DOCUMENT_POSITION_PRECEDING,
      ).toBeTruthy();
    }
  });

  it("reports the Blueprint split without offering a filter that does not exist", () => {
    render(<WorkspaceOverview data={data()} />);

    // Both halves are needed: the locked count alone reads as "fine" when half the
    // workspace has no intent written yet, and the unlocked count alone reads as
    // a to-do list when it is fully specified.
    expect(screen.getByText("1 locked · 1 not locked")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Blueprints" })).not.toBeInTheDocument();
    // No page filters by breach count, so this one reports and stops too.
    expect(screen.queryByRole("link", { name: "Open Foundation breaches" })).not.toBeInTheDocument();
  });

  it("opens the project the worst drift came from, not the unfiltered list", () => {
    render(<WorkspaceOverview data={data()} />);

    // A reader who clicks a *specific* worst wants that project's Drift. The
    // page's own project switcher still lets them go anywhere else from there.
    expect(screen.getByRole("link", { name: "Worst current drift" })).toHaveAttribute(
      "href",
      "/projects/p1/drift",
    );
    expect(screen.getByText("Acme")).toBeInTheDocument();
  });

  it("leaves worst drift unlinked when no project has a score yet", () => {
    render(
      <WorkspaceOverview
        data={data({
          totals: {
            ...data().totals,
            worstBand: null,
            worstProjectId: null,
            worstProjectName: null,
          },
        })}
      />,
    );

    expect(screen.queryByRole("link", { name: "Worst current drift" })).not.toBeInTheDocument();
    expect(screen.getByText("No data yet")).toBeInTheDocument();
  });

  it("shows workspace totals rather than a single project's numbers", () => {
    render(<WorkspaceOverview data={data()} />);

    expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByText("Personal · every project in this workspace")).toBeInTheDocument();
    expect(screen.getByTestId("project-count")).toHaveTextContent("1");
    expect(screen.getByTestId("open-violation-count")).toHaveTextContent("2");
  });

  it("does not present a project as the workspace's own drift", () => {
    render(<WorkspaceOverview data={data()} />);

    // The aggregate is labelled as an aggregate: a workspace with one project
    // never has no drift data, because that would be another project's score.
    expect(screen.getByText("Worst current drift")).toBeInTheDocument();
    expect(screen.queryByText("No drift data")).not.toBeInTheDocument();
    expect(screen.queryByText("Never captured")).not.toBeInTheDocument();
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
            worstProjectId: null,
            worstProjectName: null,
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