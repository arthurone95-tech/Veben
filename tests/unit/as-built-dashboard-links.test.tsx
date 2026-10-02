import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

vi.mock("@/lib/actions/inspect", () => ({ captureAsBuiltAction: vi.fn() }));

const AS_BUILT = {
  capture: null,
  snapshots: [],
  commits: [],
  deployments: [],
  errorGroups: [],
  runtimeErrors: [],
  foundationBreaches: 2,
};

function renderDashboard(overrides: Record<string, unknown> = {}) {
  return render(
    <AsBuiltDashboard
      projects={[{ id: "p1", name: "Test Project" }]}
      projectId="p1"
      asBuilt={AS_BUILT}
      inspections={[]}
      hasWorkspace
      workspaceId="ws1"
      {...overrides}
    />,
  );
}

describe("AsBuiltDashboard workspace-aware links", () => {
  it("carries the workspace into the Drift link", () => {
    renderDashboard();

    // With only the project id, the Drift route resolves the workspace from the
    // persisted cookie and can land on a different workspace's project.
    const link = screen.getByRole("link", { name: /see Drift/i });
    expect(link.getAttribute("href")).toBe("/drift?ws=ws1&project=p1");
  });

  it("omits the workspace parameter when there is no workspace", () => {
    renderDashboard({ workspaceId: null });

    const link = screen.getByRole("link", { name: /see Drift/i });
    expect(link.getAttribute("href")).toBe("/drift?project=p1");
  });
});
