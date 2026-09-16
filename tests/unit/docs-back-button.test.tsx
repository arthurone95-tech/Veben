import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocsBackButton } from "@/components/docs/docs-back-button";

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn() }));
const auth = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth }),
}));

describe("DocsBackButton", () => {
  beforeEach(() => {
    router.back.mockReset();
    router.push.mockReset();
    auth.getUser.mockReset();
  });

  afterEach(() => {
    window.history.replaceState({}, "", "/docs");
  });

  it("routes to the page the reader came from when a from target is present", () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    window.history.replaceState({}, "", "/docs?from=%2Fdrift");
    render(<DocsBackButton />);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(router.push).toHaveBeenCalledWith("/drift");
    expect(router.back).not.toHaveBeenCalled();
  });

  it("returns to Connections when the reader entered the docs from it", () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    window.history.replaceState({}, "", "/docs?from=%2Fconnections");
    render(<DocsBackButton />);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(router.push).toHaveBeenCalledWith("/connections");
  });

  it("calls router.back when there is history and no from target", () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    vi.spyOn(window.history, "length", "get").mockReturnValue(5);
    render(<DocsBackButton />);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("routes a signed-in reader to the dashboard when opened directly without history", async () => {
    auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    render(<DocsBackButton />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(router.push).toHaveBeenCalledWith("/projects");
    expect(router.back).not.toHaveBeenCalled();
  });

  it("routes an anonymous reader to the Veben home when opened directly without history", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    render(<DocsBackButton />);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));
    expect(router.back).not.toHaveBeenCalled();
  });
});