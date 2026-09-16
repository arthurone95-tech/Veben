import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SupportSection } from "@/components/docs/support-section";

vi.mock("next/navigation", () => ({
  usePathname: () => "/docs",
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
  }),
}));

describe("SupportSection", () => {
  it("renders the docs home Support links, with the GitHub repo opening externally", () => {
    render(<SupportSection />);
    expect(screen.getByRole("heading", { name: "Support" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Getting Started/ })).toHaveAttribute(
      "href",
      "/docs/getting-started",
    );
    expect(screen.getByRole("link", { name: /Troubleshooting/ })).toHaveAttribute(
      "href",
      "/docs/troubleshooting",
    );
    const repoLink = screen.getByRole("link", { name: /GitHub repository/ });
    expect(repoLink).toHaveAttribute("href", "https://github.com/arthurone95-tech/Veben");
    expect(repoLink).toHaveAttribute("target", "_blank");
    expect(repoLink).toHaveAttribute("rel", "noreferrer");
  });
});