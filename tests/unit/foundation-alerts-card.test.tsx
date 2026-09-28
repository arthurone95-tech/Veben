import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationAlertsCard } from "@/components/drift/foundation-alerts-card";
import type { FoundationViolationView } from "@/lib/actions/sync";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/inspect/trace-launcher", () => ({
  TraceLauncher: () => null,
}));

function violation(overrides: Partial<FoundationViolationView> = {}): FoundationViolationView {
  return {
    id: "v1",
    rule: "The project must be written in TypeScript only.",
    verdict: "violated",
    method: "deterministic",
    summary: "example.py is not TypeScript.",
    matchedFiles: ["example.py"],
    commitSha: "abc1234def",
    commitMessage: "add example",
    createdAt: "2026-09-20T10:00:00.000Z",
    ...overrides,
  };
}

function renderCard(
  violations: FoundationViolationView[],
  totalCount = violations.length,
  workspaceId: string | null = "ws1",
) {
  return render(
    <FoundationAlertsCard
      projectId="p1"
      violations={violations}
      totalCount={totalCount}
      workspaceId={workspaceId}
    />,
  );
}

function alertItems() {
  return within(screen.getByTestId("foundation-alerts-list")).getAllByRole("listitem");
}

describe("FoundationAlertsCard", () => {
  it("renders nothing when the project has no open violations", () => {
    const { container } = renderCard([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders one card per violation, keeping distinct Foundation rules separate", () => {
    renderCard([
      violation({ id: "v1", rule: "The project must be written in TypeScript only." }),
      violation({ id: "v2", rule: "Do not commit raw credentials." }),
      violation({ id: "v3", rule: "The project must follow Conventional Commits." }),
    ]);

    expect(alertItems()).toHaveLength(3);
    expect(screen.getByText("Do not commit raw credentials.")).toBeInTheDocument();
    expect(screen.getByText("The project must follow Conventional Commits.")).toBeInTheDocument();
  });

  it("keeps a rule breached by several files on one card with all its evidence", () => {
    renderCard([
      violation({
        id: "v1",
        rule: "The project must be written in TypeScript only.",
        matchedFiles: ["test.txt", "example.py", "bad-script.js"],
      }),
    ]);

    expect(alertItems()).toHaveLength(1);
    expect(screen.getByText("test.txt")).toBeInTheDocument();
    expect(screen.getByText("example.py")).toBeInTheDocument();
    expect(screen.getByText("bad-script.js")).toBeInTheDocument();
  });

  it("shows every violation and no See all action when there are 8 or fewer", () => {
    const violations = Array.from({ length: 8 }, (_, i) =>
      violation({ id: `v${i}`, rule: `Rule number ${i}` }),
    );
    renderCard(violations, 8);

    expect(alertItems()).toHaveLength(8);
    expect(screen.queryByTestId("see-all-violations")).not.toBeInTheDocument();
    expect(screen.getByText("Independent of the deviation score.")).toBeInTheDocument();
  });

  it("shows 5 with no See all action when there are 5", () => {
    const violations = Array.from({ length: 5 }, (_, i) => violation({ id: `v${i}` }));
    renderCard(violations, 5);

    expect(alertItems()).toHaveLength(5);
    expect(screen.queryByTestId("see-all-violations")).not.toBeInTheDocument();
  });

  it("shows 8 plus a See all action when there are 9", () => {
    const violations = Array.from({ length: 8 }, (_, i) => violation({ id: `v${i}` }));
    renderCard(violations, 9);

    expect(alertItems()).toHaveLength(8);
    expect(screen.getByTestId("see-all-violations")).toHaveAttribute(
      "href",
      "/drift/foundation-violations?ws=ws1&project=p1",
    );
    expect(screen.getByText("Showing 8 of 9 open violations.")).toBeInTheDocument();
  });

  it("shows 8 plus a See all action when there are 20", () => {
    const violations = Array.from({ length: 8 }, (_, i) => violation({ id: `v${i}` }));
    renderCard(violations, 20);

    expect(alertItems()).toHaveLength(8);
    expect(screen.getByTestId("see-all-violations")).toBeInTheDocument();
    expect(screen.getByText("Showing 8 of 20 open violations.")).toBeInTheDocument();
  });

  it("omits the workspace parameter from the See all link when there is no workspace", () => {
    const violations = Array.from({ length: 8 }, (_, i) => violation({ id: `v${i}` }));
    renderCard(violations, 9, null);

    expect(screen.getByTestId("see-all-violations")).toHaveAttribute(
      "href",
      "/drift/foundation-violations?project=p1",
    );
  });
});
