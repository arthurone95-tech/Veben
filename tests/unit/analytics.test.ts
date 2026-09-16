import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_EVENTS } from "@/lib/analytics/events";

const capture = vi.hoisted(() =>
  vi.fn((...args: unknown[]) => {
    void args;
    return undefined;
  }),
);
const PostHog = vi.hoisted(() => vi.fn(function () { return { capture }; }));

vi.mock("posthog-node", () => ({ PostHog }));

const cookiesMock = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: () => cookiesMock() }));

type AnalyticsModule = typeof import("@/lib/analytics/server");

async function freshModule(): Promise<AnalyticsModule> {
  return import("@/lib/analytics/server");
}

describe("trackEvent (server analytics wrapper)", () => {
  const originalKey = process.env.POSTHOG_KEY;
  const originalPub = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const originalHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;

  beforeEach(() => {
    vi.resetModules();
    PostHog.mockClear();
    capture.mockClear();
    delete process.env.POSTHOG_KEY;
    delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
  });

  afterEach(() => {
    process.env.POSTHOG_KEY = originalKey;
    process.env.NEXT_PUBLIC_POSTHOG_KEY = originalPub;
    process.env.NEXT_PUBLIC_POSTHOG_HOST = originalHost;
  });

  it("returns false and never constructs PostHog when no credentials exist", async () => {
    const { trackEvent } = await freshModule();
    expect(await trackEvent("some_event", {}, "user-1")).toBe(false);
    expect(PostHog).not.toHaveBeenCalled();
  });

  it("returns false without a userId even when configured", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://us.i.posthog.com";
    const { trackEvent } = await freshModule();
    expect(await trackEvent(APP_EVENTS.PROJECT_CREATED, {})).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it("captures an event with a hashed distinct id when configured", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://us.i.posthog.com";
    const { trackEvent, hashUserId } = await freshModule();
    const raw = "123e4567-e89b-12d3-a456-426614174000";
    const ok = await trackEvent(APP_EVENTS.PROJECT_CREATED, { count: 1 }, raw);
    expect(ok).toBe(true);
    expect(PostHog).toHaveBeenCalledWith("phc_test", { host: "https://us.i.posthog.com" });
    expect(capture).toHaveBeenCalledTimes(1);
    const payload = capture.mock.calls[0][0] as unknown as {
      distinctId: string;
      event: string;
      properties: Record<string, unknown>;
    };
    expect(payload.event).toBe(APP_EVENTS.PROJECT_CREATED);
    expect(payload.properties).toEqual({ count: 1 });
    expect(payload.distinctId).toBe(hashUserId(raw));
    expect(payload.distinctId).not.toContain(raw);
  });

  it("hashes to a deterministic 64-hex value", async () => {
    const { hashUserId } = await freshModule();
    expect(hashUserId("user-1")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashUserId("user-1")).toBe(hashUserId("user-1"));
    expect(hashUserId("user-1")).not.toBe(hashUserId("user-2"));
  });

  it("falls back to NEXT_PUBLIC_POSTHOG_KEY when POSTHOG_KEY is unset", async () => {
    process.env.NEXT_PUBLIC_POSTHOG_KEY = "phc_pub";
    process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://eu.i.posthog.com";
    const { trackEvent } = await freshModule();
    await trackEvent("event", {}, "user-1");
    expect(PostHog).toHaveBeenCalledWith("phc_pub", { host: "https://eu.i.posthog.com" });
  });

  it("never throws when capture throws synchronously", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://us.i.posthog.com";
    const { trackEvent } = await freshModule();
    capture.mockImplementationOnce(() => {
      throw new Error("sync boom");
    });
    expect(await trackEvent("event", {}, "user-1")).toBe(false);
    expect(await trackEvent("event", {}, "user-1")).toBe(true);
  });

  it("does not capture when the user opted out of analytics", async () => {
    process.env.POSTHOG_KEY = "phc_test";
    process.env.NEXT_PUBLIC_POSTHOG_HOST = "https://us.i.posthog.com";
    cookiesMock.mockResolvedValue({ get: () => ({ value: "1" }) });
    const { trackEvent } = await freshModule();
    expect(await trackEvent("event", {}, "user-1")).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });
});