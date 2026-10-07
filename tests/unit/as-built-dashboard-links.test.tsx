import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AsBuiltDashboard } from "@/components/as-built/as-built-dashboard";

const { captureAsBuiltAction, listProjectBranchesAction } = vi.hoisted(() => ({
  captureAsBuiltAction: vi.fn(),
  listProjectBranchesAction: vi.fn(),
}));

const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace }),
  usePathname: () => "/projects/p1/as-built",
}));

vi.mock("@/lib/actions/inspect", () => ({
  captureAsBuiltAction,
  listProjectBranchesAction,
}));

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

const AS_BUILT = {
  source: "production" as const,
  inspectionRef: null,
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
  asBuilt: Record<string, unknown> = AS_BUILT,
) {
  return render(
    <AsBuiltDashboard
      projectId="p1"
      asBuilt={asBuilt as never}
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
    renderDashboard({}, { ...AS_BUILT, snapshots: [SNAPSHOT] });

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
    renderDashboard({ projectId: "p9" }, { ...AS_BUILT, snapshots: [SNAPSHOT] });

    const hrefs = Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/projects/p9/as-built/snapshots");
  });
});

describe("AsBuiltDashboard responsibility cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("no longer renders the Recent Commits section", () => {
    renderDashboard();
    expect(screen.queryByText("Recent Commits")).toBeNull();
    expect(screen.queryByLabelText("View all recent commits")).toBeNull();
  });

  it("no longer renders the Inspections history section", () => {
    renderDashboard();
    expect(screen.queryByText("Inspections")).toBeNull();
    expect(screen.queryByLabelText("View all inspections")).toBeNull();
  });

  it("keeps the captured-state sections and the Inspect causal-trace entry point", () => {
    renderDashboard();
    expect(screen.getByText("Snapshots")).toBeTruthy();
    expect(screen.getByText("Runtime errors")).toBeTruthy();
    expect(screen.getByText("Deployments")).toBeTruthy();
    expect(screen.getByText("Inspect latest")).toBeTruthy();
  });
});

describe("AsBuiltDashboard Ref Capture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listProjectBranchesAction.mockResolvedValue({
      ok: true,
      branches: ["main", "feature/foundation-resolution-3"],
      complete: true,
      detail: null,
    });
    captureAsBuiltAction.mockResolvedValue({
      ok: true,
      source: "inspection",
      inspectionRef: "feature/foundation-resolution-3",
      commits: 3,
      deviation: 0.2,
      band: "minor",
      foundation: { ok: true, violations: 0 },
    });
  });

  it("labels the ref capture source 'Ref Capture' and loads branches from the repository", async () => {
    renderDashboard();

    const refCaptureButton = screen.getByRole("button", { name: "Ref Capture" });
    expect(refCaptureButton).toBeTruthy();

    fireEvent.click(refCaptureButton);

    await waitFor(() => expect(listProjectBranchesAction).toHaveBeenCalledWith("p1"));

    // Wait for the async branch load to land before opening the dropdown.
    await waitFor(() => {
      const trigger = screen.getByRole("combobox", { name: "Select a branch or ref" });
      expect(trigger).not.toBeDisabled();
    });

    const trigger = screen.getByRole("combobox", { name: "Select a branch or ref" });
    fireEvent.click(trigger);
    expect(await screen.findByText("feature/foundation-resolution-3")).toBeTruthy();
  });

  it("sends the selected ref to the capture action", async () => {
    renderDashboard();

    fireEvent.click(screen.getByRole("button", { name: "Ref Capture" }));
    await waitFor(() => expect(listProjectBranchesAction).toHaveBeenCalledWith("p1"));
    await waitFor(() => {
      const trigger = screen.getByRole("combobox", { name: "Select a branch or ref" });
      expect(trigger).not.toBeDisabled();
    });

    const trigger = screen.getByRole("combobox", { name: "Select a branch or ref" });
    fireEvent.click(trigger);
    const option = await screen.findByText("feature/foundation-resolution-3");
    fireEvent.pointerDown(option);
    fireEvent.click(option);

    fireEvent.click(screen.getByRole("button", { name: "Capture now" }));

    await waitFor(() =>
      expect(captureAsBuiltAction).toHaveBeenCalledWith("p1", {
        inspectionRef: "feature/foundation-resolution-3",
      }),
    );
  });
});