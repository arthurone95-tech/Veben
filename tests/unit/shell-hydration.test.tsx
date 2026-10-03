import * as React from "react";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi, beforeEach } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  usePathname: vi.fn(),
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("next/navigation", () => nav);

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signOut: vi.fn() } }),
}));

vi.mock("@/lib/actions/workspaces", () => ({
  listWorkspacesAction: vi.fn().mockResolvedValue([]),
}));

import { AppShell } from "@/components/dashboard/app-shell";
import { ProjectShell } from "@/components/dashboard/project-shell";
import { FoundationAlertsCard } from "@/components/drift/foundation-alerts-card";
import type { FoundationViolationView } from "@/lib/actions/sync";

function mockMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeEventListener: vi.fn(),
      addEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const NOW = new Date("2026-01-01T00:00:00.000Z").toISOString();

const VIOLATIONS: FoundationViolationView[] = [
  {
    id: "v1",
    rule: "Do not commit any .exe or .bin files.",
    verdict: "violated",
    method: "ai",
    summary: "Binary artifact found in the repository.",
    matchedFiles: ["src/a.exe", "src/b.bin"],
    commitSha: "abcdef1234567890",
    commitMessage: "Add release binaries",
    firstCommitSha: null,
    createdAt: NOW,
  },
];

function tree() {
  return (
    <AppShell workspaceId="w1" userEmail="a@b.c">
      <ProjectShell projectId="p1" projectName="Alpha" projects={[{ id: "p1", name: "Alpha" }]}>
        <FoundationAlertsCard projectId="p1" violations={VIOLATIONS} totalCount={1} />
      </ProjectShell>
    </AppShell>
  );
}

/** Render on the "server", then hydrate with `clientPath` as the pathname. */
async function hydrate(serverPath: string | null, clientPath: string | null) {
  const recoverable: string[] = [];

  nav.usePathname.mockReturnValue(serverPath);
  const html = renderToString(tree());
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.appendChild(container);

  nav.usePathname.mockReturnValue(clientPath);
  await act(async () => {
    hydrateRoot(container, tree(), {
      onRecoverableError: (error: unknown) =>
        recoverable.push(error instanceof Error ? error.message : String(error)),
    });
  });

  return recoverable;
}

describe("shell hydration", () => {
  beforeEach(() => {
    mockMatchMedia();
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));
  });

  it("hydrates cleanly on a project-scoped page", async () => {
    expect(await hydrate("/projects/p1/drift", "/projects/p1/drift")).toEqual([]);
  });

  it("hydrates cleanly on a workspace-level page", async () => {
    expect(await hydrate("/overview", "/overview")).toEqual([]);
  });

  it("keeps the sidebar markup identical to the project page it hydrates", async () => {
    // The sidebar used to render a project switcher whose presence depended on
    // the pathname, so a first render that could not see the pathname produced a
    // different sidebar and React discarded the shell subtree — which surfaced as
    // a cascade of mismatched Base UI tooltip ids in the page content.
    const sidebar = renderSidebarHtml("/projects/p1/drift");
    expect(sidebar).not.toContain("Current project");
    // The switcher still belongs to the project-scoped layout, outside the sidebar.
    expect(renderShellHtml("/projects/p1/drift")).toContain("Current project");
  });
});

function renderSidebarHtml(pathname: string): string {
  const host = document.createElement("div");
  host.innerHTML = renderShellHtml(pathname);
  const sidebar = host.querySelector('[data-slot="sidebar"]');
  return sidebar?.innerHTML ?? "";
}

function renderShellHtml(pathname: string): string {
  nav.usePathname.mockReturnValue(pathname);
  return renderToString(tree());
}