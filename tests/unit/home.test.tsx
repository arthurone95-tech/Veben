import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "@/app/page";

describe("Home", () => {
  it("renders the Veben name", () => {
    render(<Home />);
    expect(
      screen.getByRole("heading", { level: 1 }),
    ).toHaveTextContent("Veben");
  });

  it("offers Get started and Sign in CTAs linking to auth pages", () => {
    render(<Home />);
    // Base UI Button-as-link renders an <a role="button">.
    const getStarted = screen.getByRole("button", { name: /get started/i });
    const signIn = screen.getByRole("button", { name: /sign in/i });
    expect(getStarted).toHaveAttribute("href", "/signup");
    expect(signIn).toHaveAttribute("href", "/login");
  });
});