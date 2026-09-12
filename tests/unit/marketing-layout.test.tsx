import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MarketingLayout from "@/components/layout/marketing-layout";

describe("MarketingLayout header", () => {
  it("renders no header on clean-slate marketing pages", () => {
    render(<MarketingLayout>content</MarketingLayout>);
    expect(screen.queryByRole("link", { name: "Veben home" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open dashboard" })).not.toBeInTheDocument();
  });

  it("shows the brand and a Sign in link on public pages with the header enabled", () => {
    render(<MarketingLayout header>content</MarketingLayout>);
    expect(screen.getByRole("link", { name: "Veben home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("link", { name: "Open dashboard" })).not.toBeInTheDocument();
  });

  it("shows Open dashboard to signed-in visitors so they can return to the app", () => {
    render(<MarketingLayout header signedIn>content</MarketingLayout>);
    expect(screen.getByRole("link", { name: "Open dashboard" })).toHaveAttribute("href", "/projects");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
  });
});