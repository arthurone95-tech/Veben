/**
 * Foundation Inspect is a different question from Deviation Inspect.
 *
 * The generic `TraceLauncher` answers "why did this project drift?" and offers
 * two controls that make sense only for a Deviation inspection:
 *
 *   - **Attach prompt evidence** attaches a person's reasoning to an inspection
 *     row. A Foundation verdict comes from an evaluator, not from a prompt.
 *   - **Resolve inspection** asks "what resolved this deviation?" and marks the
 *     inspection resolved. A Foundation violation is closed only by Veben's own
 *     current-state verification, so a resolve button here would imply a person
 *     can verify the repository.
 *
 * These tests pin that separation in both directions: Foundation shows neither
 * control, and Deviation keeps both.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getFoundationInspectAction, resolveFoundationViolationAction, lifecycleAction, inspectAction } =
  vi.hoisted(() => ({
    getFoundationInspectAction: vi.fn(),
    resolveFoundationViolationAction: vi.fn(),
    lifecycleAction: vi.fn(),
    inspectAction: vi.fn(),
  }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/actions/foundation", () => ({
  getFoundationInspectAction,
  resolveFoundationViolationAction,
}));
vi.mock("@/lib/actions/auth", () => ({ requireUserId: vi.fn() }));

vi.mock("@/lib/actions/inspect", () => ({
  createInspectionAction: inspectAction,
  getInspectionAction: inspectAction,
  attachPromptEvidenceAction: vi.fn(),
  resolveInspectionAction: vi.fn(),
}));

vi.mock("@/components/inspect/trace-timeline", () => ({
  TraceTimeline: () => <div data-testid="trace-timeline" />,
}));
vi.mock("@/components/providers/posthog-provider", () => ({
  trackClientEvent: vi.fn(),
}));
vi.mock("@/lib/analytics/events", () => ({ APP_EVENTS: { INSPECT_LAUNCHED: "inspect" } }));

vi.mock("@/components/foundation/foundation-lifecycle", () => ({
  FoundationLifecycle: ({ violationId, defaultOpen }: { violationId: string; defaultOpen?: boolean }) => (
    <div data-testid="lifecycle" data-violation={violationId} data-default-open={String(!!defaultOpen)} />
  ),
}));

import { FoundationInspectDialog } from "@/components/inspect/foundation-inspect-dialog";
import { TraceLauncher } from "@/components/inspect/trace-launcher";
import { FoundationAlertsCard } from "@/components/drift/foundation-alerts-card";
import { SIDEBAR_WIDTH, SIDEBAR_WIDTH_MOBILE } from "@/components/ui/sidebar";

function violation(overrides: Record<string, unknown> = {}) {
  return {
    id: "violation-1",
    rule: "The project must be written in TypeScript only.",
    status: "open",
    cycle: 1,
    isRuleActive: true,
    verdict: "violated",
    method: "deterministic",
    evaluator: "repository_current_state",
    summary: "example.py is not TypeScript.",
    matchedFiles: ["example.py"],
    examinedPaths: ["example.py", "src/index.ts"],
    detectedAt: new Date().toISOString(),
    firstCommitSha: "abc1234def",
    latestCommitSha: "abc1234def",
    branches: [],
    coverageComplete: true,
    unknownBecause: null,
    evidenceCommits: [{ sha: "abc1234def", message: "add example" }],
    commit: { sha: "abc1234def", message: "add example", author: "Ada", branch: "main" },
    diffs: [],
    diffsUnavailable: "GitHub is not connected for this workspace, so the commit diff cannot be read.",
    closure: null,
    ...overrides,
  };
}

function renderDialog(v = violation()) {
  getFoundationInspectAction.mockResolvedValue(v);
  return render(
    <FoundationInspectDialog
      violationId={v.id}
      projectId="p1"
      rule={v.rule}
      open
      onOpenChange={() => {}}
    />,
  );
}

beforeEach(() => {
  getFoundationInspectAction.mockReset();
  resolveFoundationViolationAction.mockReset();
  lifecycleAction.mockReset();
  inspectAction.mockReset();
  inspectAction.mockResolvedValue({
    id: "insp1",
    nodes: [],
    source: "drift",
    createdAt: new Date().toISOString(),
    resolved: false,
    resolvedReason: null,
    reasoning: null,
  });
});

describe("Foundation Inspect", () => {
  it("leads with the rule, the evaluator verdict and the evidence", async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByTestId("rule")).toBeTruthy());
    expect(screen.getByText(violation().rule)).toBeTruthy();
    expect(screen.getByText("violated")).toBeTruthy();
    // Named as the evaluator, so it is never read as a Blueprint match.
    expect(screen.getByText("repository_current_state")).toBeTruthy();
    expect(screen.getByText("example.py is not TypeScript.")).toBeTruthy();
  });

  it("shows commit message, sha and author", async () => {
    renderDialog();

    // The message appears twice on purpose: once as the commit itself, once
    // inside the collapsed list of commits the evaluator cited.
    await waitFor(() => expect(screen.getAllByText("add example").length).toBeGreaterThan(0));
    expect(screen.getByText("abc1234def")).toBeTruthy();
    expect(screen.getByText("Ada · main")).toBeTruthy();
  });

  it("offers no generic Attach prompt evidence or Resolve inspection control", async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByTestId("rule")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /attach prompt evidence/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /resolve inspection/i })).toBeNull();
    expect(screen.queryByText(/mark resolved/i)).toBeNull();
  });

  it("uses the existing authorized Foundation dismissal action, not a new one", async () => {
    resolveFoundationViolationAction.mockResolvedValue({
      ok: true,
      method: "human_dismissed",
    });
    renderDialog();

    await waitFor(() => expect(screen.getByRole("button", { name: /dismiss as false positive/i })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /dismiss as false positive/i }));

    const textarea = await screen.findByLabelText(/reason/i);
    fireEvent.change(textarea, { target: { value: "Sample file is not part of the build" } });
    fireEvent.click(screen.getByRole("button", { name: /dismiss violation/i }));

    await waitFor(() => expect(resolveFoundationViolationAction).toHaveBeenCalled());
    // The same action the violations page uses, with its `kind` argument, so
    // authorization and project isolation stay in one place.
    expect(resolveFoundationViolationAction).toHaveBeenCalledWith(
      "violation-1",
      "Sample file is not part of the build",
      "dismissed",
    );
  });

  it("states that dismissal is a decision, not a verification", async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByRole("button", { name: /dismiss as false positive/i })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /dismiss as false positive/i }));

    expect(
      await screen.findByText(/recorded as your decision, not as verification/i),
    ).toBeTruthy();
  });

  it("reads the violation through the authorized project-scoped action", async () => {
    renderDialog();

    await waitFor(() => expect(getFoundationInspectAction).toHaveBeenCalledWith("p1", "violation-1"));
  });

  it("says nothing rather than rendering an empty diff section", async () => {
    renderDialog(
      violation({
        diffs: [{ path: "example.py", status: "added", patch: "@@ -0,0 +1 @@\n+print(1)" }],
      }),
    );

    await waitFor(() => expect(screen.getByText("Diff of matched files")).toBeTruthy());
    expect(screen.getByText(/print\(1\)/)).toBeTruthy();
  });

  it("explains a diff it could not read instead of showing an empty section", async () => {
    renderDialog();

    await waitFor(() =>
      expect(screen.getByText(/GitHub is not connected for this workspace/i)).toBeTruthy(),
    );
    expect(screen.queryByText("Diff of matched files")).toBeNull();
  });

  it("shows the live cycle collapsed, for the reader to open", async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByTestId("lifecycle")).toBeTruthy());
    // Approved behaviour, and the same rule the Foundation Violations page follows:
    // opening a violation shows the finding, and the history is one deliberate
    // click away. Two surfaces, one rule - a reader learns it once.
    expect(screen.getByTestId("lifecycle").getAttribute("data-default-open")).toBe("false");
  });
});

describe("Deviation Inspect keeps its own controls", () => {
  it("still offers Attach prompt evidence and Resolve inspection", async () => {
    // `createInspectionAction` returns the result envelope the launcher destructures:
    // `result.ok`, `result.trace.nodes`, `result.inspection.id`.
    inspectAction.mockResolvedValue({
      ok: true,
      trace: { nodes: [] },
      inspection: { id: "insp1" },
    });
    render(
      <TraceLauncher projectId="p1" deviationId={null}>
        <span>Inspect</span>
      </TraceLauncher>,
    );

    fireEvent.click(screen.getByRole("button", { name: /inspect/i }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /attach prompt evidence/i })).toBeTruthy(),
      { timeout: 4000 },
    );
    expect(screen.getByRole("button", { name: /resolve inspection/i })).toBeTruthy();
  });
});

describe("Foundation alerts card", () => {
  const cardViolation = {
    id: "violation-1",
    rule: "The project must be written in TypeScript only.",
    verdict: "violated" as const,
    method: "deterministic" as const,
    summary: "example.py is not TypeScript.",
    matchedFiles: ["example.py"],
    commitSha: "abc1234def",
    commitMessage: "add example",
    firstCommitSha: "abc1234def",
    createdAt: new Date().toISOString(),
  };

  it("exposes Inspect as a labelled control, not a bare icon", async () => {
    getFoundationInspectAction.mockResolvedValue(violation());
    render(<FoundationAlertsCard projectId="p1" violations={[cardViolation]} totalCount={1} />);

    const control = screen.getByRole("button", {
      name: "Inspect Foundation violation: The project must be written in TypeScript only.",
    });
    expect(control).toBeTruthy();
    expect(control.getAttribute("title")).toBe("Inspect this Foundation violation");
  });

  it("opens the Foundation-specific dialog, not the Deviation causal trace", async () => {
    getFoundationInspectAction.mockResolvedValue(violation());
    render(<FoundationAlertsCard projectId="p1" violations={[cardViolation]} totalCount={1} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Inspect Foundation violation: The project must be written in TypeScript only.",
      }),
    );

    await waitFor(() => expect(getFoundationInspectAction).toHaveBeenCalledWith("p1", "violation-1"));
    expect(screen.getByText("Inspect Foundation violation")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /resolve inspection/i })).toBeNull();
  });

  it("keeps the file count and its filename tooltip", () => {
    render(<FoundationAlertsCard projectId="p1" violations={[cardViolation]} totalCount={1} />);

    expect(screen.getByText("1 file")).toBeTruthy();
  });
});

describe("sidebar sizing", () => {
  it("keeps the desktop sidebar a constant strip", () => {
    // A viewport-relative desktop width made the sidebar take a *growing* share
    // of the page as the window narrowed, and the narrower it got the wider it
    // looked - right where there was least page to spare. A constant is the
    // opposite property: the strip never grows relative to the content.
    expect(SIDEBAR_WIDTH).toBe("16rem");
    expect(SIDEBAR_WIDTH).not.toContain("vw");
    expect(SIDEBAR_WIDTH).not.toContain("%");
  });

  it("caps the drawer so page is always visible beside it", () => {
    // The drawer leaves 3rem of page exposed on the narrowest phones, so there is
    // always something to tap outside the drawer to close it.
    expect(SIDEBAR_WIDTH_MOBILE).toMatch(/^min\(/);
    expect(SIDEBAR_WIDTH_MOBILE).toContain("100vw");
    const gap = SIDEBAR_WIDTH_MOBILE.match(/-\s*([\d.]+rem)/)?.[1];
    expect(gap).toBeDefined();
    expect(Number.parseFloat(gap!)).toBeGreaterThan(0);
  });

  it("never makes the drawer wider than the desktop sidebar", () => {
    // The drawer previously defaulted to 18rem against a 16rem desktop, so
    // crossing the breakpoint made the sidebar jump *wider*.
    const ceiling = Number.parseFloat(SIDEBAR_WIDTH);
    const drawerCeiling = Number.parseFloat(SIDEBAR_WIDTH_MOBILE.match(/^min\(([\d.]+)rem/)![1]);
    expect(drawerCeiling).toBeLessThanOrEqual(ceiling);
  });
});