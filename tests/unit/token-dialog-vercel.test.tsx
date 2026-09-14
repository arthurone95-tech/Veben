import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TokenConnectDialog } from "@/components/connections/token-dialog";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const actions = vi.hoisted(() => ({
  probeProviderTokenAction: vi.fn(),
  setProviderConfigAction: vi.fn(),
}));

vi.mock("@/lib/actions/connections", () => actions);

function renderDialog() {
  const onOpenChange = vi.fn();
  const onConnected = vi.fn();
  render(
    <TokenConnectDialog
      provider="vercel"
      workspaceId="ws1"
      open
      onOpenChange={onOpenChange}
      onConnected={onConnected}
    />,
  );
  return { onOpenChange, onConnected };
}

describe("TokenConnectDialog (Vercel)", () => {
  beforeEach(() => {
    actions.probeProviderTokenAction.mockReset();
    actions.setProviderConfigAction.mockReset();
  });

  it("passes the team UUID as teamId for project discovery, not the team slug", async () => {
    actions.probeProviderTokenAction
      .mockResolvedValueOnce({
        ok: true,
        login: "veben",
        teams: [{ id: "team_veben", slug: "veben", name: "Veben" }],
      })
      .mockResolvedValueOnce({
        ok: true,
        login: "veben",
        projects: [{ id: "prj_veben", name: "Veben" }],
      });
    actions.setProviderConfigAction.mockResolvedValue({ ok: true });

    renderDialog();

    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "tok" } });
    fireEvent.click(screen.getByRole("button", { name: /verify & load/i }));

    await waitFor(() => {
      expect(actions.probeProviderTokenAction).toHaveBeenCalledWith("ws1", "vercel", "tok");
    });

    fireEvent.click(screen.getByLabelText("Team"));
    const teamOption = await screen.findByRole("option", { name: "Veben" });
    fireEvent.click(teamOption);

    await waitFor(() => {
      expect(actions.probeProviderTokenAction).toHaveBeenCalledWith("ws1", "vercel", "tok", {
        teamId: "team_veben",
      });
    });

    fireEvent.click(screen.getByLabelText("Project"));
    const projectOption = await screen.findByRole("option", { name: "Veben" });
    fireEvent.click(projectOption);
    fireEvent.click(screen.getByRole("button", { name: /save connection/i }));

    await waitFor(() => {
      expect(actions.setProviderConfigAction).toHaveBeenCalledWith("ws1", "vercel", {
        teamId: "team_veben",
        projectId: "prj_veben",
      });
    });
  });
});