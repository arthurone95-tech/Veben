/**
 * The expanded violation panel: what it shows, what it must stop repeating, and
 * how it is laid out.
 *
 * Three defects are pinned here, all of them things a reader can see:
 *
 *  1. **Duplication.** The expanded panel opened by repeating the summary, the
 *     method, the verdict, the detected-at time and the first breaching commit —
 *     all five already in the collapsed row directly above. That pushed the
 *     evidence, which is the only new information, below the fold.
*  2. **Lifecycle is intentionally opt-in.** Opening the violation's details
 *     must leave the lifecycle collapsed; readers open "Show lifecycle" only
 *     when they want the additional history.
 *  3. **Actions reading as text.** At narrow widths the Dismiss/View details group
 *     wrapped under the description and read as a continuation of it.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundationViolationListRow } from "@/lib/actions/foundation";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const lifecycleProps: { violationId: string; defaultOpen: boolean | undefined }[] = [];

vi.mock("@/components/foundation/foundation-lifecycle", () => ({
  FoundationLifecycle: ({
    violationId,
    defaultOpen,
  }: {
    violationId: string;
    defaultOpen?: boolean;
  }) => {
    lifecycleProps.push({ violationId, defaultOpen });
    return <div data-testid="lifecycle" data-default-open={String(!!defaultOpen)} />;
  },
}));

vi.mock("@/components/foundation/foundation-resolution-dialog", () => ({
  FoundationResolutionDialog: () => <div data-testid="resolution-dialog" />,
  MIN_REASON_LENGTH: 10,
}));

import { FoundationCycleCard } from "@/components/foundation/foundation-cycle-card";

function row(overrides: Partial<FoundationViolationListRow> = {}): FoundationViolationListRow {
  return {
    id: "v1",
    rule: "The project must be written in TypeScript only.",
    status: "open",
    cycle: 1,
    isRuleActive: true,
    createdAt: "2026-09-20T10:00:00.000Z",
    detection: {
      method: "deterministic",
      verdict: "violated",
      summary: "example.py is not TypeScript.",
      matchedFiles: ["example.py"],
      detectedAt: "2026-09-20T10:00:00.000Z",
      firstCommitSha: "abc1234def",
      latestCommitSha: "abc1234def",
      latestCommitMessage: "add example",
      examinedPaths: [],
    },
    resolution: null,
    ...overrides,
  };
}

function renderCard(cycle: FoundationViolationListRow = row()) {
  return render(<FoundationCycleCard cycle={cycle} projectId="p1" showActions />);
}

beforeEach(() => {
  lifecycleProps.length = 0;
});

describe("collapsed row", () => {
  it("carries the summary and the first breaching commit", () => {
    renderCard();

    expect(screen.getByText("example.py is not TypeScript.")).toBeTruthy();
    expect(screen.getByText("abc1234")).toBeTruthy();
  });

  it("keeps the action group identifiable and grouped", () => {
    renderCard();

    const actions = screen.getByTestId("cycle-actions");
    // It is one group with its own test id, so a layout regression cannot quietly
    // scatter the buttons into the description.
    expect(actions).toBeTruthy();
    expect(actions.textContent).toContain("Dismiss");
    expect(actions.textContent).toContain("View details");
  });
});

describe("expanded details", () => {
  it("does not repeat the summary the collapsed row already shows", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    const details = screen.getByTestId("detection-block");
    // Exactly one rendering of the summary across the whole row: the collapsed
    // one. Duplicating it here is what pushed the evidence down.
    expect(details.textContent).not.toContain("example.py is not TypeScript.");
    expect(screen.getAllByText("example.py is not TypeScript.")).toHaveLength(1);
  });

  it("keeps the verdict and method, which the collapsed row never shows", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    // These are not duplication: the collapsed row has neither. Removing them
    // would hide how the finding was made, and a deterministic verdict must not
    // be mistaken for a model's.
    const details = screen.getByTestId("detection-block");
    expect(details.textContent).toContain("deterministic");
    expect(details.textContent).toContain("violated");
  });

  it("does not repeat the detected-at time the collapsed row already shows", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    expect(screen.getByTestId("detection-block").textContent).not.toContain("Detected");
  });

  it("keeps the matched files, which the collapsed row only counts", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    expect(screen.getByTestId("detection-block").textContent).toContain("example.py");
    // The collapsed row said "1 file"; the expanded panel names it.
    expect(screen.getByText("1 file")).toBeTruthy();
  });

  it("shows the latest breaching commit when it differs from the first", () => {
    renderCard(
      row({
        detection: {
          ...row().detection,
          firstCommitSha: "aaa1111aaa",
          latestCommitSha: "bbb2222bbb",
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    const details = screen.getByTestId("detection-block");
    expect(details.textContent).toContain("Latest breach seen at");
    expect(details.textContent).toContain("bbb2222");
    // The first commit is the collapsed row's job; repeating it here is exactly
    // the duplication being removed.
    expect(details.textContent).not.toContain("aaa1111");
  });

  it("keeps the live cycle collapsed when violation details open", () => {
    renderCard();
    expect(screen.getByTestId("lifecycle").getAttribute("data-default-open")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    // Lifecycle history is intentionally opt-in so opening details does not
    // expand the page. FoundationLifecycle's own tests cover manual opening.
    expect(screen.getByTestId("lifecycle").getAttribute("data-default-open")).toBe("false");
    expect(lifecycleProps.every((p) => p.defaultOpen !== true)).toBe(true);
  });

  it("still renders the cycle at all, so it is one click away and not hidden", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    // Collapsed is not the same as absent. Removing the section would satisfy a
    // test that only checked for "not open" and quietly take the history away.
    expect(screen.getByTestId("lifecycle")).toBeTruthy();
    expect(lifecycleProps.some((p) => p.violationId === "v1")).toBe(true);
  });

  it("marks the row expanded so it reads as one unit with its details", () => {
    const { container } = renderCard();
    // React omits the attribute entirely while collapsed, so it is absent - not
    // "false" - before and present after.
    expect(container.querySelector("[data-expanded]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /view details/i }));

    expect(container.querySelector("[data-expanded]")?.getAttribute("data-expanded")).toBe("true");
  });

  it("still offers Dismiss on an open cycle and not on a closed one", () => {
    const { unmount } = renderCard();
    expect(screen.getByRole("button", { name: /dismiss as false positive/i })).toBeTruthy();
    unmount();

    render(
      <FoundationCycleCard
        cycle={row({ status: "resolved", resolution: null })}
        projectId="p1"
        showActions
      />,
    );
    expect(screen.queryByRole("button", { name: /dismiss as false positive/i })).toBeNull();
  });
});
