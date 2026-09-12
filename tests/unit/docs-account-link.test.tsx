import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocsAccountLink } from "@/components/docs/docs-account-link";

const auth = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth }),
}));

describe("DocsAccountLink", () => {
  beforeEach(() => {
    auth.getUser.mockReset();
  });

  it("shows only Veben home when no session exists", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    render(<DocsAccountLink />);

    expect(screen.getByRole("link", { name: "Veben home" })).toHaveAttribute("href", "/");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /open dashboard/i })).not.toBeInTheDocument();
    });
  });

  it("offers Open dashboard to signed-in users", async () => {
    auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    render(<DocsAccountLink />);

    const dashboard = await screen.findByRole("button", { name: /open dashboard/i });
    expect(dashboard.closest("a")).toHaveAttribute("href", "/projects");
    expect(screen.getByRole("link", { name: "Veben home" })).toHaveAttribute("href", "/");
  });
});