import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SuggestRevision } from "@/components/drift/suggest-revision";

const { suggestRevisionAction, push } = vi.hoisted(() => ({
  suggestRevisionAction: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/actions/revisions", () => ({ suggestRevisionAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const STAGED = { content: "Proposed Blueprint v2", reason: "The product pivoted." };

describe("SuggestRevision (client)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it("renders the secondary action", () => {
    render(<SuggestRevision projectId="p1" />);
    expect(screen.getByRole("button", { name: /Suggest revision/i })).toBeDefined();
  });

  it("generates, shows the proposal, and stages it on Review in Blueprint", async () => {
    suggestRevisionAction.mockResolvedValueOnce({ ok: true, suggestion: STAGED });
    render(<SuggestRevision projectId="p1" />);

    fireEvent.click(screen.getByRole("button", { name: /Suggest revision/i }));
    await waitFor(() => expect(screen.getByText("Generating…")).toBeDefined());

    const content = await screen.findByText("Proposed Blueprint v2");
    expect(content).toBeDefined();
    expect(screen.getByText("The product pivoted.")).toBeDefined();
    expect(screen.getByText("Suggested revised Blueprint")).toBeDefined();
    expect(screen.getByText("Proposed reason")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Review in Blueprint/i }));
    expect(window.sessionStorage.getItem("veben:bprevision:p1")).toBe(JSON.stringify(STAGED));
    expect(push).toHaveBeenCalledWith("/projects/p1/blueprint");
  });

  it("shows the clean unavailable state on provider failure and disables Review in Blueprint", async () => {
    suggestRevisionAction.mockResolvedValueOnce({
      ok: false,
      code: "unavailable",
      error: "Revision suggestions are unavailable right now.",
    });
    render(<SuggestRevision projectId="p1" />);

    fireEvent.click(screen.getByRole("button", { name: /Suggest revision/i }));
    expect(await screen.findByText("Revision suggestions are unavailable right now.")).toBeDefined();
    expect(screen.getByRole("button", { name: /Review in Blueprint/i })).toHaveAttribute("disabled");
    expect(window.sessionStorage.getItem("veben:bprevision:p1")).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("Cancel closes the dialog without staging anything", async () => {
    suggestRevisionAction.mockResolvedValueOnce({ ok: true, suggestion: STAGED });
    render(<SuggestRevision projectId="p1" />);

    fireEvent.click(screen.getByRole("button", { name: /Suggest revision/i }));
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    fireEvent.click(cancel);
    expect(window.sessionStorage.getItem("veben:bprevision:p1")).toBeNull();
    await waitFor(() => expect(screen.queryByText("Suggested revision")).toBeNull());
  });
});