import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/dashboard/app-shell";

const nav = vi.hoisted(() => ({
  usePathname: vi.fn(),
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("next/navigation", () => nav);

const auth = vi.hoisted(() => ({ signOut: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth }),
}));

vi.mock("@/lib/actions/workspaces", () => ({
  listWorkspacesAction: vi.fn().mockResolvedValue([]),
}));

function mockMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("AppShell sidebar", () => {
  const push = vi.fn();

  beforeEach(() => {
    mockMatchMedia();
    nav.usePathname.mockReturnValue("/projects");
    nav.useRouter.mockReturnValue({ push, refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));
    push.mockReset();
    auth.signOut.mockReset();
    auth.signOut.mockResolvedValue(undefined);
  });

  const renderShell = () =>
    render(
      <AppShell workspaceId={null} userEmail="test@example.com">
        body
      </AppShell>,
    );

  const workspaceLinks = [
    ["Projects", "/projects"],
    ["Blueprint", "/blueprint"],
    ["Drift", "/drift"],
    ["As-Built", "/as-built"],
    ["Connections", "/connections"],
    ["History", "/history"],
  ] as const;

  it.each(workspaceLinks)("renders the %s workspace link", (label, href) => {
    renderShell();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  const generalLinks = [
    ["Upgrade to Pro", "/pricing"],
    ["Settings", "/settings"],
    ["Help / Support", "/docs?from=%2Fprojects"],
  ] as const;

  it.each(generalLinks)("renders the %s general link separated from workspace nav", (label, href) => {
    renderShell();
    const link = screen.getByRole("link", { name: label });
    expect(link).toHaveAttribute("href", href);
  });

  it("highlights the active workspace item, including nested sub-pages", () => {
    nav.usePathname.mockReturnValue("/drift/inspect");
    const { rerender } = renderShell();
    expect(screen.getByRole("link", { name: "Drift" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Blueprint" })).not.toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/blueprint/diff");
    rerender(
      <AppShell workspaceId={null} userEmail="test@example.com">
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Blueprint" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Drift" })).not.toHaveAttribute("data-active");
  });

  it("highlights the General items when on their routes", () => {
    const { rerender } = renderShell();

    nav.usePathname.mockReturnValue("/settings");
    rerender(
      <AppShell workspaceId={null} userEmail="test@example.com">
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/docs/api");
    rerender(
      <AppShell workspaceId={null} userEmail="test@example.com">
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Help / Support" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Upgrade to Pro" })).not.toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/billing");
    rerender(
      <AppShell workspaceId={null} userEmail="test@example.com">
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Upgrade to Pro" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Settings" })).not.toHaveAttribute("data-active");
  });

  it("keeps the offcanvas sidebar open when clicking outside it on desktop", () => {
    renderShell();
    const sidebar = document.querySelector('[data-slot="sidebar"]');
    expect(sidebar).toHaveAttribute("data-state", "expanded");

    fireEvent.click(screen.getByText("body"));
    expect(sidebar).toHaveAttribute("data-state", "expanded");
  });

  it("keeps the sidebar open when clicking inside the sidebar panel", () => {
    renderShell();
    const sidebar = document.querySelector('[data-slot="sidebar"]');

    fireEvent.click(screen.getByRole("link", { name: "Projects" }));
    expect(sidebar).toHaveAttribute("data-state", "expanded");
  });

  it("shows a desktop hover-preview when the sidebar is collapsed", () => {
    renderShell();
    const sidebar = document.querySelector('[data-slot="sidebar"]');
    const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });

    fireEvent.click(trigger);
    expect(sidebar).toHaveAttribute("data-state", "collapsed");

    fireEvent.mouseEnter(trigger.parentElement!);
    const preview = screen.getByRole("navigation", { name: "Sidebar preview" });
    expect(within(preview).getByRole("link", { name: "Projects" })).toHaveAttribute(
      "href",
      "/projects",
    );
    expect(within(preview).getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/history",
    );
    expect(within(preview).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(within(preview).getByRole("link", { name: "Upgrade to Pro" })).toHaveAttribute(
      "href",
      "/pricing",
    );
  });

  it("keeps the hover-preview open while the pointer crosses toward it, then hides after leaving", () => {
    vi.useFakeTimers();
    try {
      renderShell();
      const sidebar = document.querySelector('[data-slot="sidebar"]');
      const trigger = screen.getByRole("button", { name: "Toggle Sidebar" });

      fireEvent.click(trigger);
      expect(sidebar).toHaveAttribute("data-state", "collapsed");

      const wrapper = trigger.parentElement!;
      fireEvent.mouseEnter(wrapper);
      expect(screen.getByRole("navigation", { name: "Sidebar preview" })).toBeInTheDocument();

      // Leaving the hamburger toward the panel must not dismiss it instantly.
      fireEvent.mouseLeave(wrapper);
      expect(screen.getByRole("navigation", { name: "Sidebar preview" })).toBeInTheDocument();

      // Re-entering (e.g. reaching the panel) cancels the pending hide.
      fireEvent.mouseEnter(wrapper);
      act(() => vi.advanceTimersByTime(400));
      expect(screen.getByRole("navigation", { name: "Sidebar preview" })).toBeInTheDocument();

      // Only leaving and waiting out the gap window hides it.
      fireEvent.mouseLeave(wrapper);
      act(() => vi.advanceTimersByTime(400));
      expect(screen.queryByRole("navigation", { name: "Sidebar preview" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the user/account section at the bottom", () => {
    renderShell();
    expect(screen.getByRole("button", { name: /test@example\.com/ })).toBeInTheDocument();
  });

  it("offers Account and Sign out from the user menu", async () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: /test@example\.com/ }));
    fireEvent.click(await screen.findByText("Account"));
    expect(push).toHaveBeenCalledWith("/settings");

    fireEvent.click(screen.getByRole("button", { name: /test@example\.com/ }));
    fireEvent.click(await screen.findByText("Sign out"));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
  });
});