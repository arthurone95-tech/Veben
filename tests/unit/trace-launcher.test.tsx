import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import type { TraceResult } from "@/lib/engine/trace";

const actions = vi.hoisted(() => ({
  createInspectionAction: vi.fn(),
  getInspectionAction: vi.fn(),
  attachPromptEvidenceAction: vi.fn(),
  resolveInspectionAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/inspect", () => actions);

type CreateResult = { ok: boolean; trace?: { nodes: TraceResult["nodes"] }; inspection?: { id: string } };

function deferred() {
  let resolve!: (value: CreateResult) => void;
  const promise = new Promise<CreateResult>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function launchTrace() {
  render(<TraceLauncher projectId="proj-1">Inspect</TraceLauncher>);
  const launchBtn = screen.getByRole("button", { name: /inspect/i });
  fireEvent.click(launchBtn);
  fireEvent.click(launchBtn);
  return launchBtn;
}

describe("TraceLauncher · repeated Inspect", () => {
  beforeEach(() => {
    actions.createInspectionAction.mockReset();
    actions.getInspectionAction.mockReset();
    actions.attachPromptEvidenceAction.mockReset();
    actions.resolveInspectionAction.mockReset();
  });

  it("fires one createInspectionAction even when launch is clicked twice", async () => {
    const { promise, resolve } = deferred();
    actions.createInspectionAction.mockReturnValue(promise);

    launchTrace();

    expect(actions.createInspectionAction).toHaveBeenCalledTimes(1);
    expect(actions.createInspectionAction).toHaveBeenCalledWith("proj-1", undefined, undefined);

    resolve({
      ok: true,
      trace: { nodes: [] },
      inspection: { id: "insp-1" },
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /resolve inspection/i })).toBeInTheDocument(),
    );
  });

  it("fires resolveInspectionAction once when Mark resolved is double-fired", async () => {
    let resolveResolve!: (value: { ok: boolean }) => void;
    const resolvePromise = new Promise<{ ok: boolean }>((res) => {
      resolveResolve = res;
    });
    actions.createInspectionAction.mockResolvedValue({
      ok: true,
      trace: { nodes: [] },
      inspection: { id: "insp-1" },
    });
    actions.resolveInspectionAction.mockReturnValue(resolvePromise);

    launchTrace();

    const resolveBtn = await screen.findByRole("button", { name: /resolve inspection/i });
    fireEvent.click(resolveBtn);

    fireEvent.change(screen.getByPlaceholderText(/what resolved this deviation/i), {
      target: { value: "Adjusted behavior to match blueprint." },
    });

    const markResolved = screen.getByRole("button", { name: /mark resolved/i });
    fireEvent.click(markResolved);
    fireEvent.click(markResolved);

    expect(actions.resolveInspectionAction).toHaveBeenCalledTimes(1);
    expect(actions.resolveInspectionAction).toHaveBeenCalledWith("insp-1", "Adjusted behavior to match blueprint.");

    resolveResolve({ ok: true });
    await waitFor(() => expect(screen.queryByRole("button", { name: /mark resolved/i })).not.toBeInTheDocument());
    expect(await screen.findByText(/resolution/i)).toBeInTheDocument();
  });

  it("surfaces a load failure without crashing the dialog", async () => {
    actions.createInspectionAction.mockResolvedValue({ ok: false, error: "Provider rejected the request." });

    launchTrace();

    expect(await screen.findByText("Provider rejected the request.")).toBeInTheDocument();
  });
});

const REASON_NODE = {
  key: "reason",
  label: "Reason / Evidence",
  status: "ok",
  description: "The commit linked to this snapshot and the surrounding evidence.",
  items: [
    { label: "Commit message", value: "Fix nav layout to match blueprint" },
    { label: "Prompt evidence", value: "No prompt evidence captured." },
  ],
};

function storedInspection(nodes: TraceResult["nodes"], reasoning: unknown) {
  actions.createInspectionAction.mockRejectedValue(new Error("must use stored path"));
  actions.getInspectionAction.mockResolvedValue({
    id: "insp-1",
    projectId: "proj-1",
    source: "drift",
    commitSha: "abcd123",
    resolved: false,
    resolvedReason: null,
    resolvedAt: null,
    createdAt: "2026-09-01T00:00:00Z",
    nodes,
    reasoning,
  });
  render(<TraceLauncher projectId="proj-1" inspectionId="insp-1">Inspect</TraceLauncher>);
  const button = screen.getByRole("button", { name: /inspect/i });
  fireEvent.click(button);
}

describe("TraceLauncher · prompt evidence semantics (Round 3 #5)", () => {
  beforeEach(() => {
    actions.createInspectionAction.mockReset();
    actions.getInspectionAction.mockReset();
    actions.attachPromptEvidenceAction.mockReset();
    actions.resolveInspectionAction.mockReset();
  });

  it("shows the placeholder inside the Reason/Evidence node when no reasoning is attached", async () => {
    storedInspection([REASON_NODE] as TraceResult["nodes"], null);

    expect(await screen.findByText(/No prompt evidence captured\./i)).toBeInTheDocument();
    expect(screen.queryByText(/Attached reasoning/i)).not.toBeInTheDocument();
  });

  it("replaces the placeholder with attached reasoning inside the node, with no standalone panel", async () => {
    storedInspection(
      [REASON_NODE] as TraceResult["nodes"],
      { text: "Because the nav didn't match the blueprint.", attachedAt: "2026-09-01T00:00:00Z" },
    );

    expect(await screen.findByText(/Because the nav didn't match the blueprint\./i)).toBeInTheDocument();
    expect(screen.queryByText(/No prompt evidence captured\./i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Attached reasoning/i)).not.toBeInTheDocument();
  });

  it("keeps the commit message separate from prompt evidence with distinct labels", async () => {
    storedInspection(
      [REASON_NODE] as TraceResult["nodes"],
      { text: "Adjust the layout.", attachedAt: "2026-09-01T00:00:00Z" },
    );

    await screen.findByText(/Adjust the layout\./i);
    const node = screen.getByText(/Reason \/ Evidence/i).closest("li");
    expect(node).not.toBeNull();
    expect(node?.textContent).toContain("Commit message: Fix nav layout to match blueprint");
    expect(node?.textContent).toContain("Prompt evidence: Adjust the layout.");
    expect(node?.textContent).not.toContain("No prompt evidence captured.");
  });
});