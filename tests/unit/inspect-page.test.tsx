import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Link from "next/link";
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
      <InspectPage data={makeView()} />,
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
      <InspectPage data={makeView()} />,
    );

    expect(screen.getByText(/Fix nav layout to match blueprint/i)).toBeInTheDocument();
    expect(screen.getByText("Intent")).toBeInTheDocument();
    expect(screen.getByText("Reason / Evidence")).toBeInTheDocument();
    expect(screen.queryByText(/Resolution/i)).not.toBeInTheDocument();
  });

  it("distinguishes a project with no inspections from a bad inspection id", () => {
    // Reaching Inspect from the sidebar has no id in the URL. That is a normal
    // arrival, not a missing record, and the two must not read the same.
    const { unmount } = render(<InspectPage data={null} emptyReason="no-inspections" />);
    expect(screen.getByText(/No inspections yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Inspection not found/i)).not.toBeInTheDocument();
    unmount();

    render(<InspectPage data={null} emptyReason="missing" />);
    expect(screen.getByText(/Inspection not found/i)).toBeInTheDocument();
  });

  it("shows the empty state when no inspection data exists", () => {
    render(<InspectPage data={null} />);
    expect(screen.getByText(/Inspection not found/i)).toBeInTheDocument();
  });

  it("renders the supplied empty-state action when a project has no inspections", () => {
    render(
      <InspectPage
        data={null}
        emptyReason="no-inspections"
        emptyAction={
          <Link href="/projects/p1/drift" className="text-sm underline">
            Go to Drift
          </Link>
        }
      />,
    );
    expect(screen.getByRole("link", { name: /go to drift/i })).toBeInTheDocument();
  });
});
