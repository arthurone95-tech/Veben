import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { relativeTime } from "@/lib/utils/relative-time";

describe("relativeTime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-08T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders just now for recent timestamps", () => {
    expect(relativeTime("2026-09-08T11:59:30Z")).toBe("just now");
  });

  it("renders minutes", () => {
    expect(relativeTime("2026-09-08T11:30:00Z")).toBe("30m ago");
  });

  it("renders hours", () => {
    expect(relativeTime("2026-09-08T10:00:00Z")).toBe("2h ago");
  });

  it("renders days", () => {
    expect(relativeTime("2026-09-05T12:00:00Z")).toBe("3d ago");
  });

  it("falls back to a weekday for older snapshots", () => {
    expect(relativeTime("2026-08-01T00:00:00Z")).toBe("Sat");
  });

  it("returns an empty string for missing or invalid dates", () => {
    expect(relativeTime(null)).toBe("");
    expect(relativeTime("not-a-date")).toBe("");
  });
});