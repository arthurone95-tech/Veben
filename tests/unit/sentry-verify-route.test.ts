import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const captureSentryError = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/lib/monitoring", () => ({
  captureSentryError,
}));

const TOKEN = "a045e1c2035d2d8c2c540032038fe7f06949fc50f00e739e";

type RouteModule = typeof import("@/app/api/sentry-verify/route");

async function freshRoute(): Promise<RouteModule> {
  await import("@/app/api/sentry-verify/route");
  return import("@/app/api/sentry-verify/route");
}

function request(token?: string): NextRequest {
  return {
    headers: {
      get: (name: string) => (name === "x-sentry-verify-token" ? token : null),
    },
  } as unknown as NextRequest;
}

describe("sentry-verify route (temporary production verification)", () => {
  beforeEach(() => {
    vi.resetModules();
    captureSentryError.mockClear();
  });

  it("rejects GET with 405", async () => {
    const route = await freshRoute();
    const res = await route.GET();
    expect(res.status).toBe(405);
    expect(captureSentryError).not.toHaveBeenCalled();
  });

  it("rejects a request without the token header with 403", async () => {
    const route = await freshRoute();
    const res = await route.POST(request());
    expect(res.status).toBe(403);
    expect(captureSentryError).not.toHaveBeenCalled();
  });

  it("rejects a wrong token with 403", async () => {
    const route = await freshRoute();
    const res = await route.POST(request("wrong-token"));
    expect(res.status).toBe(403);
    expect(captureSentryError).not.toHaveBeenCalled();
  });

  it("captures the identifiable test error via the existing capture path and returns 200", async () => {
    const route = await freshRoute();
    const res = await route.POST(request(TOKEN));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ captured: true });
    expect(captureSentryError).toHaveBeenCalledTimes(1);
    const [error, context] = captureSentryError.mock.calls[0] as unknown as [
      Error,
      Record<string, unknown>,
    ];
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Veben Sentry production test");
    expect(context).toEqual({ purpose: "sentry-production-verification" });
  });

  it("fires only once and returns 410 afterwards", async () => {
    const route = await freshRoute();
    expect((await route.POST(request(TOKEN))).status).toBe(200);
    const res = await route.POST(request(TOKEN));
    expect(res.status).toBe(410);
    expect(captureSentryError).toHaveBeenCalledTimes(1);
  });

  it("returns 500 and stays armed when the capture path is unavailable", async () => {
    captureSentryError.mockImplementation(() => Promise.resolve(false));
    const route = await freshRoute();
    const first = await route.POST(request(TOKEN));
    expect(first.status).toBe(500);
    expect(await first.json()).toEqual({ captured: false });
    const retry = await route.POST(request(TOKEN));
    expect(retry.status).toBe(500);
    expect(await retry.json()).toEqual({ captured: false });
    expect(captureSentryError).toHaveBeenCalledTimes(2);
  });
});