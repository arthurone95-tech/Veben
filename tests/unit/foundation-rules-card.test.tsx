import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FoundationRulesCard } from "@/components/blueprint/foundation-rules-card";

const actions = vi.hoisted(() => ({
  getFoundationRulesAction: vi.fn(),
  addFoundationRuleAction: vi.fn(),
  toggleFoundationRuleAction: vi.fn(),
  deleteFoundationRuleAction: vi.fn(),
}));

vi.mock("@/lib/actions/foundation", () => actions);

const RULE = {
  id: "r1",
  rule: "never commit api keys",
  isActive: true,
  createdAt: "2026-09-08T10:00:00.000Z",
};

describe("FoundationRulesCard", () => {
  it("shows the empty state when no rules exist", async () => {
    actions.getFoundationRulesAction.mockResolvedValue({ rules: [], openViolations: 0 });

    render(<FoundationRulesCard projectId="p1" />);

    expect(await screen.findByText("No Foundation rules yet")).toBeInTheDocument();
  });

  it("adds a rule and shows it in the list", async () => {
    actions.getFoundationRulesAction
      .mockResolvedValueOnce({ rules: [], openViolations: 0 })
      .mockResolvedValueOnce({ rules: [RULE], openViolations: 0 });
    actions.addFoundationRuleAction.mockResolvedValue({ ok: true });

    render(<FoundationRulesCard projectId="p1" />);
    await screen.findByText("No Foundation rules yet");

    fireEvent.change(screen.getByLabelText("New Foundation rule"), {
      target: { value: RULE.rule },
    });
    fireEvent.click(screen.getByRole("button", { name: /add rule/i }));

    expect(actions.addFoundationRuleAction).toHaveBeenCalledWith("p1", RULE.rule);
    expect(await screen.findByText(RULE.rule)).toBeInTheDocument();
    expect(screen.getAllByText("Active")).toHaveLength(1);
  });

  it("toggles a rule's active state", async () => {
    actions.getFoundationRulesAction.mockResolvedValue({ rules: [RULE], openViolations: 0 });
    actions.toggleFoundationRuleAction.mockResolvedValue({ ok: true });

    render(<FoundationRulesCard projectId="p1" />);
    await screen.findByText(RULE.rule);

    fireEvent.click(screen.getByRole("switch", { name: /pause rule/i }));

    await waitFor(() => expect(actions.toggleFoundationRuleAction).toHaveBeenCalledWith("r1", false));
  });

  it("deletes a rule after confirmation", async () => {
    actions.getFoundationRulesAction
      .mockResolvedValueOnce({ rules: [RULE], openViolations: 0 })
      .mockResolvedValueOnce({ rules: [], openViolations: 0 });
    actions.deleteFoundationRuleAction.mockResolvedValue({ ok: true });

    render(<FoundationRulesCard projectId="p1" />);
    await screen.findByText(RULE.rule);

    fireEvent.click(screen.getByRole("button", { name: /delete rule/i }));
    expect(await screen.findByText("Delete Foundation rule?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete rule" }));

    await waitFor(() => expect(actions.deleteFoundationRuleAction).toHaveBeenCalledWith("r1"));
    expect(await screen.findByText("No Foundation rules yet")).toBeInTheDocument();
  });

  it("links to Drift when there are open alerts", async () => {
    actions.getFoundationRulesAction.mockResolvedValue({
      rules: [],
      openViolations: 3,
    });

    render(<FoundationRulesCard projectId="p1" />);

    const link = await screen.findByRole("button", { name: "3 open alerts" });
    expect(link.getAttribute("href")).toBe("/drift?project=p1");
  });

  it("carries the workspace into the Drift link", async () => {
    actions.getFoundationRulesAction.mockResolvedValue({ rules: [], openViolations: 3 });

    render(<FoundationRulesCard projectId="p1" workspaceId="ws1" />);

    // With only the project id, the Drift route resolves the workspace from the
    // persisted cookie and can land on a different workspace's project.
    const link = await screen.findByRole("button", { name: "3 open alerts" });
    expect(link.getAttribute("href")).toBe("/drift?ws=ws1&project=p1");
  });
});