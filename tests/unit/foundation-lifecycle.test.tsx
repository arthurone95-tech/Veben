import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FoundationLifecycle } from "@/components/foundation/foundation-lifecycle";

const { getFoundationLifecycleAction } = vi.hoisted(() => ({
  getFoundationLifecycleAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/foundation", () => ({ getFoundationLifecycleAction }));

const RULE = "Do not commit raw credentials.";

function event(over: Record<string, unknown> = {}) {
  return {
    id: "e1",
    cycle: 1,
    event: "detected",
    method: "deterministic",
    note: "The rule was breached.",
    commitSha: "aaaaaaa111",
    createdAt: "2026-09-20T10:00:00.000Z",
    ...over,
  };
}

function renderTrail(projectId = "p1") {
  return render(
    <FoundationLifecycle violationId="v1" rule={RULE} projectId={projectId} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getFoundationLifecycleAction.mockResolvedValue({
    state: "events",
    events: [event()],
  });
});

describe("FoundationLifecycle", () => {
  it("reads nothing until the reader asks for the trail", () => {
    renderTrail();

    // The open list is uncapped, so a per-row query to render something most
    // readers never open would be a query per open breach.
    expect(getFoundationLifecycleAction).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Show lifecycle/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("loads the trail on first open and keeps it open", async () => {
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    await waitFor(() => expect(getFoundationLifecycleAction).toHaveBeenCalledWith("v1"));
    expect(await screen.findByTestId("lifecycle-event-detected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Hide lifecycle/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("does not query again on a second open", async () => {
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));
    await screen.findByTestId("lifecycle-events");

    fireEvent.click(screen.getByRole("button", { name: /Hide lifecycle/ }));
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    expect(getFoundationLifecycleAction).toHaveBeenCalledTimes(1);
  });

  it("keeps a resolution attempt distinct from a resolution", async () => {
    getFoundationLifecycleAction.mockResolvedValue({
      state: "events",
      events: [
        event({ id: "e1", event: "detected" }),
        event({ id: "e2", event: "resolution_attempted", note: "The breach is still present." }),
        event({ id: "e3", event: "resolved", method: "human", note: "Fixed by hand." }),
      ],
    });
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    // A refused attempt must never read as a resolution.
    const attempted = await screen.findByTestId("lifecycle-event-resolution_attempted");
    expect(attempted).toHaveTextContent("Resolution attempted");
    expect(attempted).toHaveTextContent("The breach is still present.");
    expect(screen.getByTestId("lifecycle-event-resolved")).toHaveTextContent("Resolved");
  });

  it("keeps a reopen distinct from a first detection", async () => {
    getFoundationLifecycleAction.mockResolvedValue({
      state: "events",
      events: [
        event({ id: "e1", event: "reopened", cycle: 2, note: "The rule was breached again." }),
        event({ id: "e2", event: "detected", cycle: 2 }),
      ],
    });
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    const reopened = await screen.findByTestId("lifecycle-event-reopened");
    expect(reopened).toHaveTextContent("Reopened");
    expect(reopened).toHaveTextContent("Cycle 2");
  });

  it("shows a supersede as its own transition", async () => {
    getFoundationLifecycleAction.mockResolvedValue({
      state: "events",
      events: [
        event({ id: "e1", event: "detected" }),
        event({
          id: "e2",
          event: "superseded",
          commitSha: null,
          note: "The Foundation rule was deleted, so its open breach was superseded.",
        }),
      ],
    });
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    const superseded = await screen.findByTestId("lifecycle-event-superseded");
    expect(superseded).toHaveTextContent("Superseded");
    expect(superseded).toHaveTextContent("rule was deleted");
  });

  it("reports a cycle with no recorded events", async () => {
    getFoundationLifecycleAction.mockResolvedValue({ state: "none" });
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    expect(await screen.findByTestId("lifecycle-empty")).toBeInTheDocument();
  });

  it("refuses to render a trail the action would not return", async () => {
    getFoundationLifecycleAction.mockResolvedValue({ state: "unauthorized" });
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    expect(await screen.findByText(/did not return this cycle's history/)).toBeInTheDocument();
    expect(screen.queryByTestId("lifecycle-events")).not.toBeInTheDocument();
  });

  it("reports a failed read without inventing an empty history", async () => {
    getFoundationLifecycleAction.mockRejectedValue(new Error("DATABASE_URL=secret"));
    renderTrail();
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    const message = await screen.findByText(/unavailable right now/);
    expect(message).toBeInTheDocument();
    expect(message).not.toHaveTextContent("secret");
  });

  it("drops a trail that arrives after the project changed", async () => {
    let release: (value: unknown) => void = () => {};
    getFoundationLifecycleAction.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const { rerender } = render(
      <FoundationLifecycle violationId="v1" rule={RULE} projectId="p1" />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Show lifecycle/ }));

    // The switch happens while the read is in flight.
    rerender(<FoundationLifecycle violationId="v1" rule={RULE} projectId="p2" />);
    release({ state: "events", events: [event()] });

    // The previous project's events must not appear under the new project.
    await waitFor(() => expect(screen.queryByTestId("lifecycle-events")).not.toBeInTheDocument());
  });
});
