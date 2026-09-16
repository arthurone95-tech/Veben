import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "@/components/settings/settings-page";
import { ProfileCard } from "@/components/settings/profile-card";

const PROFILE = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  avatarUrl: null,
  createdAt: "2026-01-15T09:30:00.000Z",
  provider: "github",
};

const WORKSPACE = {
  id: "ws-1",
  name: "Veben Test Workspace",
  createdAt: "2026-02-01T12:00:00.000Z",
  ownerEmail: "ada@example.com",
};

const PROJECTS = [
  { id: "p1", name: "Acme" },
  { id: "p2", name: "Globex" },
];

function mockMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("SettingsPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia();
    document.cookie = "veben-default-project=; path=/; max-age=0";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the Account section with profile details", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Account" })).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getAllByText("ada@example.com").length).toBeGreaterThan(0);
    expect(screen.getByText("GitHub")).toBeInTheDocument();
  });

  it("renders the Appearance section with theme options", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "System" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Light" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dark" })).toBeInTheDocument();
  });

  it("renders the Security section with the change-password form", () => {
    render(
      <SettingsPage profile={{ ...PROFILE, provider: "email" }} workspace={WORKSPACE} projects={PROJECTS} hasPassword />,
    );
    expect(screen.getByRole("heading", { name: "Security" })).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("replaces the password form with an info note for OAuth-only accounts", () => {
    render(
      <SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} hasPassword={false} />,
    );
    expect(screen.getByRole("heading", { name: "Security" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    expect(screen.getByText(/You signed in with GitHub/)).toBeInTheDocument();
  });

  it("renders the Workspace section for the current workspace", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "Workspace" })).toBeInTheDocument();
    expect(screen.getByText("Veben Test Workspace")).toBeInTheDocument();
  });

  it("renders the Projects section with the default-project picker", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Default project" })).toBeInTheDocument();
  });

  it("renders the Data & Privacy section with the analytics toggle", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "Data & Privacy" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  });

  it("renders the About Veben section with version and legal links", () => {
    render(<SettingsPage profile={PROFILE} workspace={WORKSPACE} projects={PROJECTS} />);
    expect(screen.getByRole("heading", { name: "About Veben" })).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  });

  it("does not render Workspace or Projects without a workspace", () => {
    render(<SettingsPage profile={PROFILE} workspace={null} projects={[]} />);
    expect(screen.queryByRole("heading", { name: "Workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Projects" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "About Veben" })).toBeInTheDocument();
  });
});

describe("ProfileCard", () => {
  it("shows profile identity and detail rows in display mode", () => {
    render(<ProfileCard profile={PROFILE} />);
    expect(screen.getByText("Profile")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getAllByText("ada@example.com").length).toBeGreaterThan(0);
    expect(screen.getByText("Account created")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();
  });

  it("opens the edit form with prefilled values", () => {
    render(<ProfileCard profile={PROFILE} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    expect(screen.getByText("Edit profile")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Ada Lovelace");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });
});