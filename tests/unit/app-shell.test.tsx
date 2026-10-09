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

  const renderShell = (overrides: Record<string, unknown> = {}) =>
    render(
      <AppShell
        workspaceId={null}
        userEmail="test@example.com"
        {...overrides}
      >
        body
      </AppShell>,
    );

  const workspaceLinks = [
    ["Overview", "/overview"],
    ["Projects", "/projects"],
    ["Connections", "/connections"],
  ] as const;

  it.each(workspaceLinks)("renders the %s workspace link", (label, href) => {
    renderShell();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  const projectLinks = [
    ["Blueprint", "/projects/p1/blueprint"],
    ["Drift", "/projects/p1/drift"],
    ["As-Built", "/projects/p1/as-built"],
    ["Inspect", "/projects/p1/inspect"],
    ["History", "/projects/p1/history"],
  ] as const;

  // Project sections only exist while a project is open, so these run on a path
  // inside one. They used to run on /projects, where the sections no longer show.
  it.each(projectLinks)("scopes the %s link to the project in the URL", (label, href) => {
    nav.usePathname.mockReturnValue("/projects/p1/drift");
    renderShell();
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("offers the project root alongside the sections", () => {
    nav.usePathname.mockReturnValue("/projects/p1/drift");
    renderShell();
    // Named "Overview": the Project group above it already says which project.
    // Found by href because the workspace row is also called "Overview".
    expect(
      screen.getAllByRole("link", { name: "Overview" }).map((l) => l.getAttribute("href")),
    ).toContain("/projects/p1");
  });

  it("nests Projects under Overview and keeps it marked inside a project", () => {
    // Overview is the landing page; Projects is what it leads to. Once the user is
    // in the projects area, the row appears indented under Overview and stays lit
    // all the way down into a project, so the hierarchy does not collapse at the
    // moment they drill in.
    nav.usePathname.mockReturnValue("/overview");
    renderShell();
    expect(screen.queryByRole("link", { name: "Projects" })).not.toBeInTheDocument();

    /** The sidebar row, ignoring the hamburger preview's copy of the same nav. */
    const navRow = (name: string) =>
      screen.getAllByRole("link", { name }).find((l) => l.hasAttribute("data-nested"))!;

    nav.usePathname.mockReturnValue("/projects");
    renderShell();
    const onDirectory = navRow("Projects");
    expect(onDirectory).toHaveAttribute("href", "/projects");
    expect(onDirectory).toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/projects/p1/drift");
    renderShell();
    expect(navRow("Projects")).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Drift" })).toHaveAttribute("data-active");
  });

  it("shows Foundation Violations only while the user is on it", () => {
    // On Drift it is one click from the Drift dashboard's own violations card, so
    // a permanent row advertised a destination the user was already next to.
    nav.usePathname.mockReturnValue("/projects/p1/drift");
    renderShell();
    expect(screen.queryByRole("link", { name: "Foundation Violations" })).not.toBeInTheDocument();

    nav.usePathname.mockReturnValue("/projects/p1/drift/foundation-violations");
    renderShell();
    expect(
      screen.getByRole("link", { name: "Foundation Violations" }),
    ).toHaveAttribute("href", "/projects/p1/drift/foundation-violations");
  });

  it("offers no project sections on a workspace-level page", () => {
    // The remembered project is still recorded, but offering its sections here
    // repeated the project rows already on the Projects directory.
    nav.usePathname.mockReturnValue("/projects");
    renderShell();
    expect(screen.getByRole("link", { name: "Projects" })).toBeInTheDocument();
    for (const [label] of projectLinks) {
      expect(screen.queryByRole("link", { name: label })).not.toBeInTheDocument();
    }
    // Matched by href, not name: the workspace row is legitimately also called
    // "Overview", and only the project group is absent here.
    expect(screen.queryByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/overview",
    );
    expect(screen.queryByRole("link", { name: "Projects" })).toHaveAttribute(
      "href",
      "/projects",
    );
  });

  it("offers no project sections on the workspace overview", () => {
    nav.usePathname.mockReturnValue("/overview");
    renderShell();
    expect(screen.queryByRole("link", { name: "Drift" })).not.toBeInTheDocument();
  });

  it("takes the project from the URL, not from a remembered one", () => {
    nav.usePathname.mockReturnValue("/projects/p2/drift");
    renderShell();
    expect(screen.getByRole("link", { name: "Drift" })).toHaveAttribute(
      "href",
      "/projects/p2/drift",
    );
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

  it("highlights the active section, including nested sub-pages", () => {
    nav.usePathname.mockReturnValue("/projects/p1/as-built/snapshots");
    const { rerender } = renderShell();
    expect(screen.getByRole("link", { name: "As-Built" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Blueprint" })).not.toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/projects/p1/blueprint/diff");
    rerender(
      <AppShell
        workspaceId={null}
        userEmail="test@example.com"
      >
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Blueprint" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Drift" })).not.toHaveAttribute("data-active");
  });

  it("highlights Inspect on its own route rather than marking Drift", () => {
    nav.usePathname.mockReturnValue("/projects/p1/inspect");
    renderShell();

    expect(screen.getByRole("link", { name: "Inspect" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Drift" })).not.toHaveAttribute("data-active");
  });

  it("follows the project in the URL rather than the remembered one", () => {
    // The shell was told p1 was last visited, but the user is inside p2.
    nav.usePathname.mockReturnValue("/projects/p2/drift");
    renderShell();

    const drift = screen.getByRole("link", { name: "Drift" });
    expect(drift).toHaveAttribute("href", "/projects/p2/drift");
    expect(drift).toHaveAttribute("data-active");
  });

  it.each(["/overview", "/projects", "/settings", "/pricing"])(
    "keeps the sidebar free of a project switcher on %s",
    (path) => {
      // The switcher belongs to the project-scoped layout. Repeating it in the
      // sidebar showed a dropdown that could only offer the remembered project,
      // and its presence depended on the pathname (docs/14).
      nav.usePathname.mockReturnValue(path);
      renderShell();
      expect(screen.queryByRole("combobox", { name: /current project/i })).not.toBeInTheDocument();
    },
  );

  it("keeps the sidebar free of a project switcher on a project page too", () => {
    nav.usePathname.mockReturnValue("/projects/p1/drift");
    renderShell();
    expect(screen.queryByRole("combobox", { name: /current project/i })).not.toBeInTheDocument();
  });

  it("highlights the General items when on their routes", () => {
    const { rerender } = renderShell();

    nav.usePathname.mockReturnValue("/settings");
    rerender(
      <AppShell
        workspaceId={null}
        userEmail="test@example.com"
      >
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/docs/api");
    rerender(
      <AppShell
        workspaceId={null}
        userEmail="test@example.com"
      >
        body
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Help / Support" })).toHaveAttribute("data-active");
    expect(screen.getByRole("link", { name: "Upgrade to Pro" })).not.toHaveAttribute("data-active");

    nav.usePathname.mockReturnValue("/billing");
    rerender(
      <AppShell
        workspaceId={null}
        userEmail="test@example.com"
      >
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
    nav.usePathname.mockReturnValue("/projects/p1/history");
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
      "/projects/p1/history",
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