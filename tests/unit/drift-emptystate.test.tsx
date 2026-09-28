import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { DriftDashboard } from "@/components/drift/drift-dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/sync", () => ({
  syncProjectAction: vi.fn(),
  DRIFT_VIOLATION_PREVIEW: 8,
}));

const emptyDrift = {
  latestScore: null,
  band: null,
  thresholdExceeded: false,
  latestDeviationId: null,
  history: [],
  commits: [],
  blueprintVersion: 1,
  blueprintContent: null,
  deviationMethod: "lexical" as "lexical" | "embeddings",
  violations: [],
  violationsTotal: 0,
};

type BaseProps = ComponentProps<typeof DriftDashboard>;

function renderDrift(overrides: Partial<BaseProps>) {
  const props: BaseProps = {
    projects: [{ id: "p1", name: "Example App" }],
    projectId: "p1",
    hasWorkspace: true,
    workspaceId: null,
    drift: { ...emptyDrift, githubConnected: true },
    ...overrides,
  };
  render(<DriftDashboard {...props} />);
}

describe("DriftDashboard · empty state distinguishes connection from data", () => {
  it("with GitHub connected and no data, it says No data yet and offers Sync now", () => {
    renderDrift({ drift: { ...emptyDrift, githubConnected: true } });

    expect(screen.getByText("No data yet")).toBeInTheDocument();
    expect(screen.getByText(/GitHub is connected\./)).toBeInTheDocument();
    // The empty state offers Sync now (in addition to the Deviation Score card).
    expect(screen.getAllByRole("button", { name: /sync now/i }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("link", { name: /connect github/i })).not.toBeInTheDocument();
  });

  it("with GitHub disconnected, it still says Connect GitHub and links to Connections", () => {
    renderDrift({ drift: { ...emptyDrift, githubConnected: false } });

    expect(screen.getAllByText("Connect GitHub").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Connect GitHub and sync this project/)).toBeInTheDocument();
    expect(screen.queryByText("No data yet")).not.toBeInTheDocument();
  });
});