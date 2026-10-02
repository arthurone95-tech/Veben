import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriftDashboard } from "@/components/drift/drift-dashboard";
import type { DriftView } from "@/lib/actions/sync";

/**
 * Regression cover for the client-side project switch that showed the previous
 * project's Foundation alerts (and every other project-scoped number) under the
 * newly selected project until a manual refresh.
 */
let urlProject: string | null = "p1";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(urlProject ? { project: urlProject } : {}),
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

const PROJECTS = [
  { id: "p1", name: "Alpha Project" },
  { id: "p2", name: "Beta Project" },
];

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
  return render(
    <DriftDashboard
      projects={PROJECTS}
      projectId={projectId}
      drift={drift}
      hasWorkspace
      workspaceId="ws1"
    />,
  );
}

beforeEach(() => {
  urlProject = "p1";
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("DriftDashboard project switching", () => {
  it("renders the selected project's own Foundation alerts when the URL matches the payload", () => {
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.queryByTestId("drift-loading")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha rule only")).toBeInTheDocument();
  });

  it("never shows the previous project's Foundation alerts while the new payload is in flight", () => {
    // The URL already points at Beta, but the payload still holds Alpha's data.
    urlProject = "p2";
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.getByTestId("drift-loading")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Alpha rule only")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Alpha rule only is broken."),
    ).not.toBeInTheDocument();
  });

  it("shows no project-scoped metric from the previous project during a switch", () => {
    urlProject = "p2";
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.queryByText("40%")).not.toBeInTheDocument();
    expect(screen.queryByText("Blueprint v3 as reference")).not.toBeInTheDocument();
  });

  it("keeps the project picker aligned with the URL during a switch", () => {
    urlProject = "p2";
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    const picker = screen.getByRole("combobox");
    expect(picker).toHaveTextContent("Beta Project");
  });

  it("returns to normal rendering when the switch lands and the URL matches again", () => {
    // Switching back to Alpha: the payload and the URL agree again.
    urlProject = "p1";
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.queryByTestId("drift-loading")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveTextContent("Alpha Project");
    expect(screen.getByText("Alpha rule only")).toBeInTheDocument();
  });

  it("treats a payload with no drift data as loading without claiming a busy switch", () => {
    renderDashboard("p1", null);

    expect(screen.getByTestId("drift-loading")).toHaveAttribute("aria-busy", "false");
  });

  it("does not claim a switch when the URL carries no project parameter", () => {
    urlProject = null;
    renderDashboard("p1", viewFor("p1", "Alpha rule only"));

    expect(screen.queryByTestId("drift-loading")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha rule only")).toBeInTheDocument();
  });
});
