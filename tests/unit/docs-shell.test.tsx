import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocsShell } from "@/components/docs/docs-shell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/docs/drift",
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
  }),
}));

describe("DocsShell", () => {
  it("renders the title, description, and sidebar navigation", () => {
    render(
      <DocsShell title="Drift" description="The gap between intent and reality.">
        <p>Drift content</p>
      </DocsShell>,
    );
    expect(screen.getByRole("heading", { name: "Drift" })).toBeInTheDocument();
    expect(screen.getByText("The gap between intent and reality.")).toBeInTheDocument();
    expect(screen.getByLabelText("Documentation")).toBeInTheDocument();
    for (const label of ["Overview", "Getting Started", "Blueprint", "Inspect", "Connections", "History", "Billing", "API", "Troubleshooting"]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "Drift" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Drift content")).toBeInTheDocument();
  });

  it("keeps the docs header minimal: no side links, just a back control", () => {
    render(<DocsShell title="Overview">docs</DocsShell>);
    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Veben home" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /open dashboard/i })).not.toBeInTheDocument();
  });
});