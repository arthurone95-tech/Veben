import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationViolationsPage } from "@/components/foundation/foundation-violations-page";
import type {
  FoundationClosedCyclesResult,
  FoundationViolationListRow,
  FoundationViolationsPageResult,
} from "@/lib/actions/foundation";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// The page renders cards that lazily call server actions, so the module is
// replaced. Its types are erased at compile time and survive the mock.
vi.mock("@/lib/actions/foundation", () => ({
  getFoundationLifecycleAction: vi.fn(),
  resolveFoundationViolationAction: vi.fn(),
}));

/**
 * A cycle closed by Veben's own current-state verification. The `resolved` status
 * alone cannot express this, so `resolution_method` is the authority the page
 * reads to decide whether a closed cycle is Resolved or Dismissed.
 */
function verifiedCycle(overrides: Partial<FoundationViolationListRow> = {}): FoundationViolationListRow {
  return row({
    status: "resolved",
    resolution: {
      method: "current_state",
      resolvedBy: "current_state",
      resolvedAt: "2026-09-21T10:00:00.000Z",
      note: "The forbidden condition is absent.",
      resolutionCommitSha: "def5678def",
      automaticProof: null,
      humanProof: null,
    },
    ...overrides,
  });
}

/** A cycle a person closed by dismissing the detection as a false positive. */
function dismissedCycle(overrides: Partial<FoundationViolationListRow> = {}): FoundationViolationListRow {
  return row({
    status: "resolved",
    resolution: {
      method: "human_dismissed",
      resolvedBy: "user:u1",
      resolvedAt: "2026-09-21T10:00:00.000Z",
      note: "The sample file is not part of the build.",
      resolutionCommitSha: null,
      automaticProof: null,
      humanProof: { resolvedBy: "user:u1", reasonLength: 34, decidedAt: "2026-09-21T10:00:00.000Z" },
    },
    ...overrides,
  });
}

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
      latestCommitMessage: null,
      examinedPaths: [],
    },
    resolution: null,
    ...overrides,
  };
}

function violating(
  violations: FoundationViolationListRow[],
  extra: Partial<Extract<FoundationViolationsPageResult, { state: "violations" }>> = {},
): FoundationViolationsPageResult {
  return { state: "violations", activeRules: 3, pausedRules: 0, parkedByPausedRules: 0, violations, ...extra };
}

function closed(
  cycles: FoundationViolationListRow[],
  extra: Partial<Extract<FoundationClosedCyclesResult, { state: "cycles" }>> = {},
): FoundationClosedCyclesResult {
  return { state: "cycles", cycles, truncated: false, ...extra };
}

function renderPage(
  result: FoundationViolationsPageResult | null,
  overrides: {
    projectId?: string | null;
    projectName?: string | null;
    closed?: FoundationClosedCyclesResult | null;
  } = {},
) {
  return render(
    <FoundationViolationsPage
      projectId={overrides.projectId === undefined ? "p1" : overrides.projectId}
      projectName={overrides.projectName === undefined ? "Test Project" : overrides.projectName}
      result={result}
      closed={overrides.closed === undefined ? { state: "none" } : overrides.closed}
    />,
  );
}

function listItems(testId = "foundation-violations-list") {
  return within(screen.getByTestId(testId)).getAllByRole("listitem");
}

describe("FoundationViolationsPage", () => {
  it("lists every open violation with no 8-item cap", () => {
    const violations = Array.from({ length: 20 }, (_, i) =>
      row({ id: `v${i}`, rule: `Rule number ${i}` }),
    );
    renderPage(violating(violations));

    expect(listItems()).toHaveLength(20);
    expect(screen.getByTestId("violations-total")).toHaveTextContent("20 open violations");
  });

  it("renders one entry per violation, with distinct rules kept separate", () => {
    renderPage(
      violating([
        row({ id: "v1", rule: "The project must be written in TypeScript only." }),
        row({ id: "v2", rule: "Do not commit raw credentials." }),
      ]),
    );

    expect(listItems()).toHaveLength(2);
    expect(screen.getByText("The project must be written in TypeScript only.")).toBeInTheDocument();
    expect(screen.getByText("Do not commit raw credentials.")).toBeInTheDocument();
  });

  it("shows the evidence of a rule breached by several files on a single entry", () => {
    renderPage(
      violating([
        row({
          id: "v1",
          rule: "The project must be written in TypeScript only.",
          detection: {
            method: "deterministic",
            verdict: "violated",
            summary: "Three files are not TypeScript.",
            matchedFiles: ["test.txt", "example.py", "bad-script.js"],
            detectedAt: "2026-09-20T10:00:00.000Z",
            firstCommitSha: "abc1234def",
            latestCommitSha: "abc1234def",
            latestCommitMessage: null,
            examinedPaths: [],
          },
        }),
      ]),
    );

    expect(listItems()).toHaveLength(1);
    expect(screen.getByText("test.txt")).toBeInTheDocument();
    expect(screen.getByText("example.py")).toBeInTheDocument();
    expect(screen.getByText("bad-script.js")).toBeInTheDocument();
  });

  it("names the current project and carries no Back to Drift button", () => {
    renderPage(violating([row()]));

    expect(
      screen.getByText(/Open breaches of non-negotiable constraints in Test Project/),
    ).toBeInTheDocument();
    // The page lives under Drift in the URL, so the project shell's breadcrumb
    // ("Project / Drift / Foundation Violations") is the way back. A page-level
    // button duplicated that trail and could drift out of step with it.
    expect(screen.queryByText("Back to Drift")).not.toBeInTheDocument();
  });

  it("uses the singular form for a single open violation", () => {
    renderPage(violating([row()]));

    expect(screen.getByTestId("violations-total")).toHaveTextContent("1 open violation");
  });

  it("shows a clean state only when a capture exists and no active rule is breached", () => {
    renderPage({ state: "clean", activeRules: 2, pausedRules: 0, parkedByPausedRules: 0 });

    expect(screen.getByText("No open violations")).toBeInTheDocument();
    expect(screen.getByTestId("state-clean")).toBeInTheDocument();
    expect(screen.queryByTestId("foundation-violations-list")).not.toBeInTheDocument();
  });

  it("discloses a parked breach even when the active rules are clean", () => {
    renderPage({ state: "clean", activeRules: 1, pausedRules: 2, parkedByPausedRules: 1 });

    expect(screen.getByTestId("state-clean")).toBeInTheDocument();
    expect(screen.getByTestId("parked-note")).toHaveTextContent("1");
  });

  it("does not claim a clean Foundation for a project that was never scanned", () => {
    renderPage({ state: "unscanned", activeRules: 2, pausedRules: 0 });

    expect(screen.getByRole("heading", { name: "Not checked yet" })).toBeInTheDocument();
    expect(screen.getByTestId("state-unscanned")).toBeInTheDocument();
    expect(screen.queryByText("No open violations")).not.toBeInTheDocument();
  });

  it("does not claim compliance when the project has no Foundation rules at all", () => {
    renderPage({ state: "no_rules", pausedRules: 0 });

    expect(screen.getByRole("heading", { name: "No Foundation rules" })).toBeInTheDocument();
    expect(screen.queryByText("No open violations")).not.toBeInTheDocument();
  });

  it("does not report a Foundation state for a project the user cannot access", () => {
    renderPage({ state: "unauthorized" });

    expect(screen.getByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByTestId("foundation-violations-list")).not.toBeInTheDocument();
  });

  it("discloses breaches held back by paused rules instead of hiding them", () => {
    renderPage(violating([row()], { pausedRules: 2, parkedByPausedRules: 1 }));

    const note = screen.getByTestId("parked-note");
    expect(note).toHaveTextContent("2 paused rules are excluded from this list");
    expect(note).toHaveTextContent("including 1 open breach held back");
    expect(note).toHaveTextContent("not treated as satisfied");
  });

  it("omits the parked note when nothing is paused", () => {
    renderPage(violating([row()]));

    expect(screen.queryByTestId("parked-note")).not.toBeInTheDocument();
  });

  it("shows no data at all when no project is selected", () => {
    renderPage(null, { projectId: null, projectName: null });

    expect(screen.getByRole("heading", { name: "Select a project" })).toBeInTheDocument();
    expect(screen.queryByTestId("foundation-violations-list")).not.toBeInTheDocument();
    expect(screen.queryByTestId("violations-total")).not.toBeInTheDocument();
  });

  describe("cycle views", () => {
    it("starts on the open view", () => {
      renderPage(violating([row()]), { closed: closed([verifiedCycle({ id: "c1" })]) });

      expect(screen.getByRole("button", { name: /Open/ })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("foundation-violations-list")).toBeInTheDocument();
    });

    it("shows an empty history without ever calling it a compliance claim", () => {
      renderPage(
        { state: "clean", activeRules: 1, pausedRules: 0, parkedByPausedRules: 0 },
        { closed: { state: "none" } },
      );
      fireEvent.click(screen.getByRole("button", { name: /^Resolved/ }));

      expect(screen.getByRole("heading", { name: "No resolved cycles yet" })).toBeInTheDocument();
      // "No resolved cycles" is not "the Foundation holds", and the copy says so.
      expect(screen.queryByText("No open violations")).not.toBeInTheDocument();
    });

    it("lists resolved cycles in the resolved view", () => {
      renderPage(violating([row()]), {
        closed: closed([
          row({
            id: "c1",
            status: "resolved",
            resolution: {
              method: "current_state",
              resolvedBy: "current_state",
              resolvedAt: "2026-09-21T10:00:00.000Z",
              note: "The forbidden condition is absent.",
              resolutionCommitSha: "def5678",
              automaticProof: {
                mode: "full",
                ref: "refs/heads/main",
                verifiedCommit: "def5678def",
                verifiedTree: "tree123",
                ancestry: "descendant",
                detectionCommitSha: "abc1234",
                pathsExamined: 42,
                pathsSample: ["config/secrets.ts"],
                contentReads: 1,
                note: "Absent from the verified current state.",
                decidedAt: "2026-09-21T10:00:00.000Z",
              },
              humanProof: null,
            },
          }),
        ]),
      });
      fireEvent.click(screen.getByRole("button", { name: /^Resolved/ }));

      expect(listItems("foundation-resolved-list")).toHaveLength(1);
      expect(screen.getByTestId("resolved-total")).toHaveTextContent("1 resolved cycle");
    });

    it("shows all three lifecycle sections in the all view", () => {
      renderPage(violating([row()]), {
        closed: closed([
          verifiedCycle({ id: "c1" }),
          dismissedCycle({ id: "c2" }),
        ]),
      });
      fireEvent.click(screen.getByRole("button", { name: /^All/ }));

      expect(screen.getByTestId("view-all")).toBeInTheDocument();
      expect(screen.getByTestId("foundation-violations-list")).toBeInTheDocument();
      expect(screen.getByTestId("foundation-resolved-list")).toBeInTheDocument();
      expect(screen.getByTestId("foundation-dismissed-list")).toBeInTheDocument();
    });

    it("counts each view so a hidden list is still known to exist", () => {
      renderPage(violating([row(), row({ id: "v2" })]), {
        closed: closed([
          verifiedCycle({ id: "c1" }),
          dismissedCycle({ id: "c2" }),
        ]),
      });

      expect(screen.getByRole("button", { name: /^Open/ })).toHaveTextContent("2");
      expect(screen.getByRole("button", { name: /^Resolved/ })).toHaveTextContent("1");
      expect(screen.getByRole("button", { name: /^Dismissed/ })).toHaveTextContent("1");
      expect(screen.getByRole("button", { name: /^All/ })).toHaveTextContent("4");
    });

    it("discloses a truncated history rather than implying completeness", () => {
      renderPage(
        { state: "clean", activeRules: 1, pausedRules: 0, parkedByPausedRules: 0 },
        {
          closed: closed(
            [verifiedCycle({ id: "c1" })],
            { truncated: true },
          ),
        },
      );
      fireEvent.click(screen.getByRole("button", { name: /^Resolved/ }));

      expect(screen.getByTestId("resolved-truncated")).toHaveTextContent("most recent");
    });

    it("does not report a history for a project the user cannot access", () => {
      renderPage({ state: "unauthorized" }, { closed: { state: "unauthorized" } });
      fireEvent.click(screen.getByRole("button", { name: /^Resolved/ }));

      expect(screen.getByRole("heading", { name: "No access" })).toBeInTheDocument();
      expect(screen.queryByTestId("foundation-resolved-list")).not.toBeInTheDocument();
    });
  });

  describe("resolution controls", () => {
    it("offers Dismiss as the only manual action on an open violation", () => {
      renderPage(violating([row()]));

      // Resolve is gone: a human may not mark a violation resolved, because
      // Resolved must mean Veben verified the repository itself.
      expect(screen.queryByRole("button", { name: /^Resolve violation/ })).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: "Dismiss as false positive: The project must be written in TypeScript only.",
        }),
      ).toBeInTheDocument();
    });

    it("offers no decision on a resolved cycle", () => {
      renderPage(
        { state: "clean", activeRules: 1, pausedRules: 0, parkedByPausedRules: 0 },
        {
          closed: closed([verifiedCycle({ id: "c1" })]),
        },
      );
      fireEvent.click(screen.getByRole("button", { name: /Resolved/ }));

      expect(screen.queryByRole("button", { name: /^Resolve violation/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Dismiss as false positive/ })).not.toBeInTheDocument();
    });
  });

  describe("lifecycle views", () => {
    it("separates automatically resolved cycles from dismissed ones", () => {
      // Both carry the stored `resolved` status; only `resolution_method`
      // distinguishes a verified fix from a person dismissing a detection, so a
      // dismissed cycle must never be counted or listed as Resolved.
      renderPage(
        { state: "clean", activeRules: 1, pausedRules: 0, parkedByPausedRules: 0 },
        {
          closed: closed([
            verifiedCycle({ id: "v1" }),
            dismissedCycle({ id: "v2" }),
          ]),
        },
      );

      fireEvent.click(screen.getByRole("button", { name: /^Resolved/ }));
      expect(screen.getByTestId("resolved-total")).toHaveTextContent("1 resolved cycle");
      expect(screen.queryByText("v2")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /^Dismissed/ }));
      expect(screen.getByTestId("dismissed-total")).toHaveTextContent("1 dismissed cycle");
    });

    it("counts Open, Resolved, Dismissed and All from the rows themselves", () => {
      renderPage(
        violating([
          row({ id: "o1" }),
          row({ id: "o2" }),
        ]),
        {
          closed: closed([
            verifiedCycle({ id: "v1" }),
            dismissedCycle({ id: "v2" }),
          ]),
        },
      );

      expect(screen.getByRole("button", { name: /^Open2/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Resolved1/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Dismissed1/ })).toBeInTheDocument();
      // All is the sum of the three, not a fourth count over a different set.
      expect(screen.getByRole("button", { name: /^All4/ })).toBeInTheDocument();
    });
  });
});
