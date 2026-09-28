import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationViolationsPage } from "@/components/foundation/foundation-violations-page";
import type { FoundationViolationListRow } from "@/lib/actions/foundation";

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

function renderPage(
  violations: FoundationViolationListRow[] | null,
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
      violations={violations}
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
    renderPage(violations);

    expect(listItems()).toHaveLength(20);
    expect(screen.getByTestId("violations-total")).toHaveTextContent("20 open violations");
  });

  it("renders one entry per violation, with distinct rules kept separate", () => {
    renderPage([
      row({ id: "v1", rule: "The project must be written in TypeScript only." }),
      row({ id: "v2", rule: "Do not commit raw credentials." }),
    ]);

    expect(listItems()).toHaveLength(2);
    expect(screen.getByText("The project must be written in TypeScript only.")).toBeInTheDocument();
    expect(screen.getByText("Do not commit raw credentials.")).toBeInTheDocument();
  });

  it("shows the evidence of a rule breached by several files on a single entry", () => {
    renderPage([
      row({
        id: "v1",
        rule: "The project must be written in TypeScript only.",
        matchedFiles: ["test.txt", "example.py", "bad-script.js"],
      }),
    ]);

    expect(listItems()).toHaveLength(1);
    expect(screen.getByText("test.txt")).toBeInTheDocument();
    expect(screen.getByText("example.py")).toBeInTheDocument();
    expect(screen.getByText("bad-script.js")).toBeInTheDocument();
  });

  it("names the current project and links back to Drift", () => {
    renderPage([row()]);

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

  it("shows a clean state when the project has no open violations", () => {
    renderPage([]);

    expect(screen.getByText("No open violations")).toBeInTheDocument();
    expect(screen.queryByTestId("foundation-violations-list")).not.toBeInTheDocument();
  });

  it("shows no data at all when the user is not authorized for the project", () => {
    renderPage(null, { projectId: null, projectName: null });

    expect(screen.getByRole("heading", { name: "Select a project" })).toBeInTheDocument();
    expect(screen.queryByTestId("foundation-violations-list")).not.toBeInTheDocument();
    expect(screen.queryByTestId("violations-total")).not.toBeInTheDocument();
  });

  it("uses the singular form for a single open violation", () => {
    renderPage([row()]);

    expect(screen.getByTestId("violations-total")).toHaveTextContent("1 open violation");
  });
});
