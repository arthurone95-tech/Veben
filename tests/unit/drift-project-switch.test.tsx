import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DriftDashboard } from "@/components/drift/drift-dashboard";
import type { DriftView } from "@/lib/actions/sync";

/**
 * DriftDashboard renders exactly one project's payload.
 *
 * The guard that used to live here - holding back the previous project's numbers
 * while a switch was in flight - now belongs to ProjectShell, which compares the
 * pathname's project to the server's. What remains here is that the dashboard
 * shows the payload it was given and never invents one.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/components/inspect/trace-launcher", () => ({ TraceLauncher: () => null }));
vi.mock("recharts", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    AreaChart: Stub,
    Area: () => null,
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
  };
});

function viewFor(project: string, rule: string): DriftView {
  return {
    latestScore: 0.4,
    band: "minor",
    thresholdExceeded: false,
    latestDeviationId: "d1",
    history: [{ at: "2026-09-20T10:00:00.000Z", score: 0.4, band: "minor" }],
    commits: [],
    blueprintVersion: 3,
    blueprintContent: null,
    githubConnected: true,
    deviationMethod: "lexical",
    violations: [
      {
        id: `${project}-v1`,
        rule,
        verdict: "violated",
        method: "deterministic",
        summary: `${rule} is broken.`,
        matchedFiles: [`${project}.py`],
        commitSha: "abc1234def",
        commitMessage: "add file",
        firstCommitSha: null,
        createdAt: "2026-09-20T10:00:00.000Z",
      },
    ],
    violationsTotal: 1,
  };
}

function renderDashboard(projectId: string | null, drift: DriftView | null) {
  return render(<DriftDashboard projectId={projectId} drift={drift} />);
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("DriftDashboard payload rendering", () => {
  it("shows the Foundation alerts of the project it was given", () => {
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.queryByTestId("drift-loading")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha rule only")).toBeInTheDocument();
  });

  it("shows a loading state rather than an empty Drift when there is no payload", () => {
    renderDashboard("p1", null);

    expect(screen.getByTestId("drift-loading")).toBeInTheDocument();
  });

  it("links to the Blueprint of the project in the URL", () => {
    // Before a Blueprint is locked there is no score yet, so the page shows the
    // "lock the Blueprint first" state, which points at this project's Blueprint.
    renderDashboard("p1", {
      ...viewFor("p1", "Alpha rule only"),
      blueprintVersion: null,
      latestScore: null,
      latestDeviationId: null,
    } as DriftView);

    // Queried by text rather than by role: Button renders its `render={<a/>}`
    // with role="button", so these navigational anchors are not exposed as links.
    const anchor = screen.getByText("Open Blueprint").closest("a");
    expect(anchor?.getAttribute("href")).toBe("/projects/p1/blueprint");
  });

  it("offers no project-scoped link at all when there is no project", () => {
    renderDashboard(null, null);

    expect(screen.getByRole("heading", { name: "Select a project" })).toBeInTheDocument();
    expect(
      Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href")),
    ).not.toContain("/blueprint");
  });
});