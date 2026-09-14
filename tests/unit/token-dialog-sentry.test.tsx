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
      provider="sentry"
      workspaceId="ws1"
      open
      onOpenChange={onOpenChange}
      onConnected={onConnected}
    />,
  );
  return { onOpenChange, onConnected };
}

describe("TokenConnectDialog (Sentry)", () => {
  beforeEach(() => {
    actions.probeProviderTokenAction.mockReset();
    actions.setProviderConfigAction.mockReset();
  });

  it(
    "passes the organization slug (never the numeric ID) for the Sentry scope",
    async () => {
      actions.probeProviderTokenAction
        .mockResolvedValueOnce({
          ok: true,
          login: "veben",
          orgs: [{ id: "4512076585828352", slug: "veben", name: "Veben" }],
        })
        .mockResolvedValueOnce({
          ok: true,
          login: "veben",
          projects: [{ slug: "javascript-nextjs", name: "javascript-nextjs" }],
        });
      actions.setProviderConfigAction.mockResolvedValue({ ok: true });

      renderDialog();

      fireEvent.change(screen.getByLabelText("API token"), { target: { value: "tok" } });
      fireEvent.click(screen.getByRole("button", { name: /verify & load/i }));

      await waitFor(() => {
        expect(actions.probeProviderTokenAction).toHaveBeenCalledWith("ws1", "sentry", "tok");
      });

      fireEvent.click(screen.getByLabelText("Organization"));
      const orgOption = await screen.findByRole("option", { name: "Veben" });
      fireEvent.click(orgOption);

      await waitFor(() => {
        expect(actions.probeProviderTokenAction).toHaveBeenCalledWith("ws1", "sentry", "tok", {
          org: "veben",
        });
      });

      fireEvent.click(screen.getByLabelText("Project"));
      const projectOption = await screen.findByRole("option", { name: "javascript-nextjs" });
      fireEvent.click(projectOption);
      fireEvent.click(screen.getByRole("button", { name: /save connection/i }));

      await waitFor(() => {
        expect(actions.setProviderConfigAction).toHaveBeenCalledWith("ws1", "sentry", {
          org: "veben",
          project: "javascript-nextjs",
        });
      });
    },
    20_000,
  );
});