import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthForm } from "@/components/auth/auth-form";

const nav = vi.hoisted(() => ({
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("next/navigation", () => nav);

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signInWithPassword: vi.fn(), signInWithOAuth: vi.fn() } }),
}));

describe("AuthForm", () => {
  it("surfaces ?error=auth from the OAuth callback instead of showing a bare form", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams("error=auth"));

    render(<AuthForm mode="login" />);

    expect(screen.getByText("Authentication failed. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in$/i })).toBeInTheDocument();
  });

  it("renders a clean form when no provider error is present", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));

    render(<AuthForm mode="login" />);

    expect(screen.queryByText("Authentication failed. Please try again.")).not.toBeInTheDocument();
  });
});