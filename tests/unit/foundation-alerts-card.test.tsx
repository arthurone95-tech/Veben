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
    firstCommitSha: null,
    createdAt: "2026-09-20T10:00:00.000Z",
    ...overrides,
  };
}

function renderCard(violations: FoundationViolationView[], totalCount = violations.length) {
  return render(
    <FoundationAlertsCard projectId="p1" violations={violations} totalCount={totalCount} />,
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
      "/projects/p1/drift/foundation-violations",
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

  it("keeps the See all link inside the project it was rendered for", () => {
    const violations = Array.from({ length: 8 }, (_, i) => violation({ id: `v${i}` }));
    renderCard(violations, 9);

    // The project id is in the path, so the link needs no query parameter and
    // cannot drift into another project or workspace.
    const href = screen.getByTestId("see-all-violations").getAttribute("href") ?? "";
    expect(href).toBe("/projects/p1/drift/foundation-violations");
    expect(href).not.toContain("?");
  });

  it("names the first breaching commit separately from the latest commit shown", () => {
    // The commit already displayed is the newest one still breaching; without a
    // label it reads as the commit that introduced the breach. Both are
    // abbreviated and split across elements, so they are matched by content.
    const { container } = renderCard([
      violation({ id: "v1", commitSha: "9999999def", firstCommitSha: "1111111aaa" }),
    ]);
    expect(container).toHaveTextContent("9999999");
    expect(container).toHaveTextContent(/First breached at\s*1111111/);
  });

  it("does not repeat the commit when the first breach is the commit shown", () => {
    renderCard([violation({ id: "v1", commitSha: "1111111aaa", firstCommitSha: "1111111aaa" })]);

    expect(screen.queryByText(/First breached at/)).not.toBeInTheDocument();
  });

  it("stays a read-only preview: no decision control and no lifecycle control", () => {
    renderCard([violation()]);

    // The Drift card is a capped preview. A resolution control or a lifecycle
    // disclosure here would turn it into a management surface.
    expect(screen.queryByRole("button", { name: /resolve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /dismiss/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/show lifecycle/i)).not.toBeInTheDocument();
  });

  it("cannot reach the human resolution action from its source", async () => {
    // A rendered-absence assertion above would still pass if the control were
    // added later behind a condition this fixture does not trigger, so the
    // guarantee is also pinned at the source.
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const source = await readFile(
      join(process.cwd(), "components/drift/foundation-alerts-card.tsx"),
      "utf8",
    );

    expect(source).not.toContain("resolveFoundationViolationAction");
    expect(source).not.toContain("FoundationResolutionDialog");
    expect(source).not.toContain("FoundationLifecycle");
  });
});
