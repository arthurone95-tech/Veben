import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthForm } from "@/components/auth/auth-form";
import { DEFAULT_LANDING_PATH } from "@/lib/utils/landing-path";

const nav = vi.hoisted(() => ({
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("next/navigation", () => nav);

const signInWithPassword = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { signInWithPassword, signInWithOAuth: vi.fn() },
  }),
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

  it("shows an eye toggle that reveals and hides the password on the sign-in form", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));

    render(<AuthForm mode="login" />);

    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    expect(screen.queryByRole("button", { name: "Show password" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "user@example.com" } });
    fireEvent.change(input, { target: { value: "secret-pass" } });
    expect(screen.getByRole("button", { name: "Show password" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input).toHaveAttribute("type", "password");
  });

  it("restores the hidden state when the password field is cleared", async () => {
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));

    render(<AuthForm mode="login" />);

    const input = screen.getByLabelText("Password");
    fireEvent.change(input, { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");

    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveAttribute("type", "password");
    expect(screen.queryByRole("button", { name: "Show password" })).not.toBeInTheDocument();
  });

  it("shows the eye toggle on the create-account form as well", () => {
    nav.useRouter.mockReturnValue({ push: vi.fn(), refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));

    render(<AuthForm mode="signup" />);

    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    expect(screen.queryByRole("button", { name: "Show password" })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "a-new-account-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
  });

  it("sends a successful sign-in to the shared landing path, not to /projects", async () => {
    const push = vi.fn();
    nav.useRouter.mockReturnValue({ push, refresh: vi.fn() });
    nav.useSearchParams.mockReturnValue(new URLSearchParams(""));
    signInWithPassword.mockResolvedValue({ error: null });

    render(<AuthForm mode="login" />);

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in$/i }));

    await vi.waitFor(() => expect(push).toHaveBeenCalled());
    expect(push).toHaveBeenCalledWith(DEFAULT_LANDING_PATH);
    expect(push).not.toHaveBeenCalledWith("/projects");
  });
});