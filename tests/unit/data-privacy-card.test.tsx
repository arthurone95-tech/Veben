import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataPrivacyCard } from "@/components/settings/data-privacy-card";
import { readStoredOptOut, writeStoredOptOut } from "@/components/shared/privacy-preference";

const { exportDataAction } = vi.hoisted(() => ({
  exportDataAction: vi.fn(),
}));

vi.mock("@/lib/actions/data", () => ({ exportDataAction }));

const createObjectURL = vi.hoisted(() => vi.fn(() => "blob:mock"));
const revokeObjectURL = vi.hoisted(() => vi.fn());
const anchorClick = vi.hoisted(() => vi.fn());

describe("DataPrivacyCard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = "veben-analytics-opt-out=; path=/; max-age=0";
    exportDataAction.mockReset();
    exportDataAction.mockResolvedValue({ ok: true, exportedAt: "", data: { workspaces: [] } });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
    Object.defineProperty(HTMLAnchorElement.prototype, "click", { writable: true, configurable: true, value: anchorClick });
    anchorClick.mockClear();
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the analytics toggle and download button", () => {
    render(<DataPrivacyCard />);
    expect(screen.getByText("Data & privacy")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  });

  it("shows analytics disabled when an opt-out is stored", () => {
    writeStoredOptOut(true);
    render(<DataPrivacyCard />);
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "false");
  });

  it("shows analytics enabled when no opt-out is stored", () => {
    render(<DataPrivacyCard />);
    expect(screen.getByRole("switch", { name: "Usage analytics" })).toHaveAttribute("aria-checked", "true");
  });

  it("persists the opt-out when the toggle is flipped and shows confirmation", async () => {
    render(<DataPrivacyCard />);
    fireEvent.click(screen.getByRole("switch", { name: "Usage analytics" }));
    expect(await screen.findByText("Analytics preference updated.")).toBeInTheDocument();
    expect(readStoredOptOut()).toBe(true);
  });

  it("downloads the exported data as JSON when Download is clicked", async () => {
    exportDataAction.mockResolvedValue({
      ok: true,
      exportedAt: "2030-01-01T00:00:00.000Z",
      data: { workspaces: [{ id: "w1", name: "W", projects: [] }] },
    });
    render(<DataPrivacyCard />);
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await waitFor(() => expect(exportDataAction).toHaveBeenCalled());
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Your data has been downloaded.")).toBeInTheDocument();
  });

  it("shows an error banner when the export action fails", async () => {
    exportDataAction.mockResolvedValue({ ok: false, error: "boom" });
    render(<DataPrivacyCard />);
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    expect(await screen.findByText("Could not prepare your data. Please try again.")).toBeInTheDocument();
    expect(anchorClick).not.toHaveBeenCalled();
  });
});