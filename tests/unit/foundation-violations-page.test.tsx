import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationViolationsPage } from "@/components/foundation/foundation-violations-page";
import type { FoundationViolationListRow, FoundationViolationsPageResult } from "@/lib/actions/foundation";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function row(overrides: Partial<FoundationViolationListRow> = {}): FoundationViolationListRow {
  return {
    id: "v1",
    rule: "The project must be written in TypeScript only.",
    verdict: "violated",
    method: "deterministic",
    summary: "example.py is not TypeScript.",
    matchedFiles: ["example.py"],
    commitSha: "abc1234def",
    commitMessage: null,
    createdAt: "2026-09-20T10:00:00.000Z",
    ...overrides,
  };
}

function violating(
  violations: FoundationViolationListRow[],
  extra: Partial<Extract<FoundationViolationsPageResult, { state: "violations" }>> = {},
): FoundationViolationsPageResult {
  return { state: "violations", activeRules: 3, pausedRules: 0, parkedByPausedRules: 0, violations, ...extra };
}

function renderPage(
  result: FoundationViolationsPageResult | null,
  overrides: { projectId?: string | null; projectName?: string | null } = {},
) {
  return render(
    <FoundationViolationsPage
      projects={[
        { id: "p1", name: "Test Project" },
        { id: "p2", name: "Second Project" },
      ]}
      projectId={overrides.projectId === undefined ? "p1" : overrides.projectId}
      workspaceId="ws1"
      projectName={overrides.projectName === undefined ? "Test Project" : overrides.projectName}
      result={result}
    />,
  );
}

function listItems() {
  return within(screen.getByTestId("foundation-violations-list")).getAllByRole("listitem");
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
          matchedFiles: ["test.txt", "example.py", "bad-script.js"],
        }),
      ]),
    );

    expect(listItems()).toHaveLength(1);
    expect(screen.getByText("test.txt")).toBeInTheDocument();
    expect(screen.getByText("example.py")).toBeInTheDocument();
    expect(screen.getByText("bad-script.js")).toBeInTheDocument();
  });

  it("names the current project and links back to Drift", () => {
    renderPage(violating([row()]));

    expect(
      screen.getByText(/Open breaches of non-negotiable constraints in Test Project\./),
    ).toBeInTheDocument();
    expect(screen.getByText("Back to Drift")).toHaveAttribute(
      "href",
      "/drift?ws=ws1&project=p1",
    );
    expect(screen.getByRole("link", { name: "Drift" })).toHaveAttribute(
      "href",
      "/drift?ws=ws1&project=p1",
    );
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
    // Silently dropping this would be the same false-clean defect as the page's
    // original behaviour, just for a paused rule instead of an aged-out commit.
    expect(screen.getByTestId("parked-note")).toBeInTheDocument();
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
    expect(screen.queryByText("No open violations")).not.toBeInTheDocument();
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
});
