import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettingsPage } from "@/components/settings/settings-page";

describe("SettingsPage", () => {
  it("renders the minimal Phase 4 settings destination", () => {
    render(<SettingsPage />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText(/Settings are coming in a later phase/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Settings arrive in a later phase" })).toBeInTheDocument();
  });
});