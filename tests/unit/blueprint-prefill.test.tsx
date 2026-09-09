import { render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BlueprintPage } from "@/components/blueprint/blueprint-page";

vi.mock("@/components/blueprint/foundation-rules-card", () => ({
  FoundationRulesCard: () => null,
}));
vi.mock("@/components/dashboard/use-persisted-project", () => ({
  usePersistedProject: () => undefined,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/actions/blueprint", () => ({
  getBlueprintAction: vi.fn(async () => ({ blueprint: null, revisions: [] })),
  lockBlueprintAction: vi.fn(),
  unlockBlueprintAction: vi.fn(),
}));

const STAGED = { content: "Proposed Blueprint v2", reason: "The product pivoted." };

const lockedBlueprint = {
  version: 2,
  content: "Old True North",
  isLocked: true,
  createdAt: new Date().toISOString(),
};

describe("BlueprintPage staged-suggestion prefill (docs/16 §3.4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it("applies a staged suggestion once: prefills the editor, shows the muted banner, clears the stage", async () => {
    window.sessionStorage.setItem("veben:bprevision:p1", JSON.stringify(STAGED));
    // StrictMode double-invokes effects on mount; the staged content must
    // survive that (the reset effect would otherwise clobber it — docs/14 §31).
    render(
      <StrictMode>
        <BlueprintPage
          projects={[]}
          projectId="p1"
          blueprint={lockedBlueprint}
          revisions={[]}
          hasWorkspace
        />
      </StrictMode>,
    );

    const editor = (await screen.findByTestId("blueprint-editor")) as HTMLElement;
    await waitFor(() => expect(editor.textContent).toContain("Proposed Blueprint v2"));
    expect(editor.textContent).not.toContain("Old True North");
    expect(
      await screen.findByText(/Suggested revision loaded — review, then Lock Blueprint to apply/i),
    ).toBeDefined();
    expect(window.sessionStorage.getItem("veben:bprevision:p1")).toBeNull();
  });

  it("ignores a staged suggestion for a different project", async () => {
    window.sessionStorage.setItem("veben:bprevision:other", JSON.stringify(STAGED));
    render(
      <StrictMode>
        <BlueprintPage
          projects={[]}
          projectId="p1"
          blueprint={lockedBlueprint}
          revisions={[]}
          hasWorkspace
        />
      </StrictMode>,
    );

    expect(await screen.findByText("Old True North")).toBeDefined();
    expect(screen.queryByText(/Suggested revision loaded/i)).toBeNull();
    expect(window.sessionStorage.getItem("veben:bprevision:other")).not.toBeNull();
  });
});