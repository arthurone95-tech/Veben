import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityCard } from "@/components/settings/security-card";

const { changePasswordAction } = vi.hoisted(() => ({
  changePasswordAction: vi.fn(),
}));

vi.mock("@/lib/actions/security", () => ({ changePasswordAction }));

describe("SecurityCard", () => {
  beforeEach(() => {
    changePasswordAction.mockReset();
    changePasswordAction.mockResolvedValue({ ok: true });
  });

  it("renders the change-password form fields", () => {
    render(<SecurityCard hasPassword provider="email" />);
    expect(screen.getByText("Change password")).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm new password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  it("warns when the new passwords do not match", async () => {
    render(<SecurityCard hasPassword />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-pass" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-pass-1" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-pass-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("New passwords do not match.")).toBeInTheDocument();
    expect(changePasswordAction).not.toHaveBeenCalled();
  });

  it("submits the new password and confirms the change", async () => {
    render(<SecurityCard hasPassword />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-pass" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-pass-1" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-pass-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(changePasswordAction).toHaveBeenCalledWith({
        currentPassword: "old-pass",
        newPassword: "new-pass-1",
      }),
    );
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
  });

  it("clears the fields after a successful change", async () => {
    render(<SecurityCard hasPassword />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-pass" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-pass-1" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-pass-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await screen.findByText("Password changed.");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(screen.getByLabelText("Confirm new password")).toHaveValue("");
  });

  it("shows a server-side error from the action", async () => {
    changePasswordAction.mockResolvedValue({ ok: false, error: "Current password is incorrect." });
    render(<SecurityCard hasPassword />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "wrong" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-pass-1" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "new-pass-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Current password is incorrect.")).toBeInTheDocument();
  });

  it("clears the form when Cancel is clicked", () => {
    render(<SecurityCard hasPassword />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });

  it("shows an info note for OAuth-only accounts instead of the form", () => {
    render(<SecurityCard hasPassword={false} provider="github" />);
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    expect(screen.getByText(/You signed in with GitHub/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });
});