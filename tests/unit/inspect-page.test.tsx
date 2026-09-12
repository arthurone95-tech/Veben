import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InspectPage } from "@/components/inspect/inspect-page";
import type { InspectionPageView } from "@/lib/actions/inspect";

const actions = vi.hoisted(() => ({
  attachPromptEvidenceAction: vi.fn(),
  resolveInspectionAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/inspect", () => actions);

const NODES: InspectionPageView["nodes"] = [
  {
    key: "intent",
    label: "Intent",
    status: "ok",
    description: "Best-matching Blueprint line.",
    items: [{ label: "Blueprint line", value: "We build a semantic connective layer." }],
  },
  {
    key: "reason",
    label: "Reason / Evidence",
    status: "ok",
    description: "Commit linked to the snapshot.",
    items: [{ label: "Commit message", value: "Fix nav layout" }],
  },
];

function makeView(overrides: Partial<InspectionPageView> = {}): InspectionPageView {
  return {
    id: "insp-1",
    projectId: "p1",
    source: "drift",
    commitSha: "abcd1234",
    resolved: false,
    resolvedReason: null,
    resolvedAt: null,
    createdAt: "2026-09-01T00:00:00Z",
    nodes: NODES,
    reasoning: null,
    commit: { sha: "abcd1234", message: "Fix nav layout to match blueprint", author: "qa" },
    ...overrides,
  };
}

describe("InspectPage", () => {
  beforeEach(() => {
    actions.attachPromptEvidenceAction.mockReset();
    actions.resolveInspectionAction.mockReset();
    actions.resolveInspectionAction.mockResolvedValue({ ok: true });
    actions.attachPromptEvidenceAction.mockResolvedValue({ ok: true });
  });

  it("passes the inspection id and trim reason when resolving, then shows the resolution box", async () => {
    render(
      <InspectPage projects={[]} projectId="p1" projectName="Test" data={makeView()} workspaceId="ws-1" />,
    );

    fireEvent.click(screen.getByRole("button", { name: /resolve inspection/i }));
    fireEvent.change(screen.getByPlaceholderText(/what resolved this deviation/i), {
      target: { value: "  Matches blueprint now.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: /mark resolved/i }));

    await waitFor(() => expect(actions.resolveInspectionAction).toHaveBeenCalledWith("insp-1", "Matches blueprint now."));
    expect(await screen.findByText(/resolution/i)).toBeInTheDocument();
    expect(await screen.findByText(/Matches blueprint now\./i)).toBeInTheDocument();
  });

  it("renders the commit hero and causal trace nodes", () => {
    render(
      <InspectPage projects={[]} projectId="p1" projectName="Test" data={makeView()} workspaceId="ws-1" />,
    );

    expect(screen.getByText(/Fix nav layout to match blueprint/i)).toBeInTheDocument();
    expect(screen.getByText("Intent")).toBeInTheDocument();
    expect(screen.getByText("Reason / Evidence")).toBeInTheDocument();
    expect(screen.queryByText(/Resolution/i)).not.toBeInTheDocument();
  });

  it("shows the empty state when no inspection data exists", () => {
    render(<InspectPage projects={[]} projectId="p1" projectName="Test" data={null} workspaceId="ws-1" />);
    expect(screen.getByText(/Inspection not found/i)).toBeInTheDocument();
  });
});