import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "@/app/page";

describe("Home", () => {
  it("renders a Veben-branded landing page", () => {
    render(<Home />);
    expect(screen.getByText("Build what you meant to build.")).toBeInTheDocument();
  });

  it("offers Get started and Sign in CTAs linking to auth pages", () => {
    render(<Home />);
    // These only navigate, so they are real links rather than buttons.
    const getStarted = screen.getAllByRole("link", { name: /get started/i });
    const signIn = screen.getAllByRole("link", { name: /sign in/i });
    expect(getStarted.length).toBeGreaterThan(0);
    expect(signIn.length).toBeGreaterThan(0);
    expect(getStarted[0]).toHaveAttribute("href", "/signup");
    expect(signIn[0]).toHaveAttribute("href", "/login");
  });
});