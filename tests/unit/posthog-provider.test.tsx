import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { PostHogProvider, PostHogPageView, trackClientEvent } from "@/components/providers/posthog-provider";

// The provider module reads NEXT_PUBLIC_POSTHOG_KEY/HOST at import time. In the
// test environment they are unset, which is exactly the "analytics disabled"
// configuration that must fail safe.
const capture = vi.hoisted(() => vi.fn());
vi.mock("posthog-js", () => ({
  __esModule: true,
  default: { init: vi.fn(), capture },
}));

describe("PostHogProvider (client, analytics disabled)", () => {
  beforeEach(() => {
    capture.mockClear();
    window.localStorage.clear();
    document.cookie = "veben-analytics-opt-out=; path=/; max-age=0";
  });

  it("renders children unchanged when no analytics credentials exist", () => {
    render(
      <PostHogProvider>
        <p>hello</p>
      </PostHogProvider>,
    );
    expect(screen.getByText("hello")).toBeDefined();
  });

  it("PostHogPageView renders nothing and never captures without credentials", () => {
    const { container } = render(
      <PostHogPageView />,
    );
    expect(container.innerHTML).toBe("");
    expect(capture).not.toHaveBeenCalled();
  });

  it("trackClientEvent returns false and never throws without credentials", () => {
    expect(trackClientEvent("inspect_launched")).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it("trackClientEvent fails safe on window-less (SSR) environment", () => {
    const win = globalThis.window;
    Object.defineProperty(globalThis, "window", { value: undefined, configurable: true });
    try {
      expect(trackClientEvent("inspect_launched")).toBe(false);
    } finally {
      Object.defineProperty(globalThis, "window", { value: win, configurable: true });
    }
  });

  it("trackClientEvent returns false when the user opted out of analytics", () => {
    window.localStorage.setItem("veben-analytics-opt-out", "1");
    expect(trackClientEvent("inspect_launched")).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });
});