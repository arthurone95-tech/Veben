import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ProjectOverview,
  type ProjectOverviewData,
} from "@/components/projects/project-overview";

/**
 * The project overview used to render a "Sections" grid listing Blueprint,
 * Drift, As-Built, Inspect and History, directly beneath the sidebar that
 * already listed the same five. It now reports state only, so the same
 * navigation is not offered twice on one screen.
 */

function makeData(overrides: Partial<ProjectOverviewData> = {}): ProjectOverviewData {
  return {
    id: "p1",
    name: "Alpha Project",
    repoUrl: "https://github.com/acme/alpha",
    blueprintVersion: 3,
    isLocked: true,
    latestScore: 82,
    latestBand: "on-track",
    latestAt: "2026-09-01T00:00:00Z",
    lastCapturedAt: "2026-09-01T00:00:00Z",
    hasOpenViolations: false,
    ...overrides,
  };
}

const SECTIONS = ["Blueprint", "Drift", "As-Built", "Inspect", "History"];

describe("ProjectOverview", () => {
  it("reports the headline state of the project", () => {
    render(<ProjectOverview overview={makeData()} />);

    expect(screen.getByRole("heading", { name: "Alpha Project" })).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("locked")).toBeInTheDocument();
    expect(screen.getByText("No open breach")).toBeInTheDocument();
  });

  it("does not repeat the project sections already in the sidebar", () => {
    // The regression this guards: the sidebar lists these, so a second copy here
    // meant the same five links appeared twice on one screen.
    render(<ProjectOverview overview={makeData()} />);

    for (const section of SECTIONS) {
      expect(screen.queryByRole("link", { name: section })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { name: "Sections" })).not.toBeInTheDocument();
  });

  it("links to the repository, which is content rather than navigation", () => {
    render(<ProjectOverview overview={makeData()} />);
    expect(screen.getByRole("link", { name: "https://github.com/acme/alpha" })).toBeInTheDocument();
  });

  it("says when no repository is connected", () => {
    render(<ProjectOverview overview={makeData({ repoUrl: null })} />);
    expect(screen.getByText(/No repository connected yet/i)).toBeInTheDocument();
  });

  it("explains that a never-captured project has nothing to measure yet", () => {
    render(<ProjectOverview overview={makeData({ lastCapturedAt: null, latestScore: null, latestBand: null, latestAt: null })} />);
    expect(screen.getByText(/Nothing captured yet/i)).toBeInTheDocument();
  });

  it("flags an open Foundation breach", () => {
    render(<ProjectOverview overview={makeData({ hasOpenViolations: true })} />);
    expect(screen.getByText("Open breach")).toBeInTheDocument();
  });
});