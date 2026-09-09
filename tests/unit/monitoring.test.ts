import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn(() => undefined));

vi.mock("@sentry/nextjs", () => ({
  captureException,
}));

type MonitoringModule = typeof import("@/lib/monitoring");

async function freshModule(): Promise<MonitoringModule> {
  await import("@/lib/monitoring");
  return import("@/lib/monitoring");
}

describe("captureSentryError (docs/16 §7, M3)", () => {
  const original = process.env.SENTRY_DSN;
  const originalPublic = process.env.NEXT_PUBLIC_SENTRY_DSN;

  beforeEach(() => {
    vi.resetModules();
    captureException.mockClear();
    delete process.env.SENTRY_DSN;
    delete process.env.NEXT_PUBLIC_SENTRY_DSN;
  });

  afterEach(() => {
    process.env.SENTRY_DSN = original;
    process.env.NEXT_PUBLIC_SENTRY_DSN = originalPublic;
  });

  it("returns false and never loads the SDK when no DSN is configured", async () => {
    const { captureSentryError } = await freshModule();
    expect(await captureSentryError(new Error("boom"))).toBe(false);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("captures an Error object with redacted sensitive context", async () => {
    process.env.SENTRY_DSN = "https://public@o1.ingest.example/1";
    const { captureSentryError } = await freshModule();
    const ok = await captureSentryError(new Error("boom"), {
      provider: "github",
      accessToken: "ghp_super-secret",
      reason: "rate limited",
    });
    expect(ok).toBe(true);
    expect(captureException).toHaveBeenCalledTimes(1);
    const [error, options] = captureException.mock.calls[0] as unknown as [
      Error,
      { extra: Record<string, unknown> },
    ];
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("boom");
    expect(options.extra).toEqual({
      provider: "github",
      accessToken: "[redacted]",
      reason: "rate limited",
    });
  });

  it("redacts values under a broad set of sensitive key names", async () => {
    process.env.SENTRY_DSN = "https://public@o1.ingest.example/1";
    const { captureSentryError } = await freshModule();
    await captureSentryError(new Error("x"), {
      token: "a",
      apiKey: "b",
      password: "c",
      clientSecret: "d",
      databaseUrl: "e",
      fine: "keep",
    });
    const [, options] = captureException.mock.calls[0] as unknown as [
      Error,
      { extra: Record<string, unknown> },
    ];
    expect(options.extra).toEqual({
      token: "[redacted]",
      apiKey: "[redacted]",
      password: "[redacted]",
      clientSecret: "[redacted]",
      databaseUrl: "[redacted]",
      fine: "keep",
    });
  });

  it("wraps non-Error payloads before reporting", async () => {
    process.env.SENTRY_DSN = "https://public@o1.ingest.example/1";
    const { captureSentryError } = await freshModule();
    await captureSentryError("string boom", {});
    const [error] = captureException.mock.calls[0] as unknown as [Error];
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("string boom");
  });

  it("never throws when the SDK call fails", async () => {
    process.env.SENTRY_DSN = "https://public@o1.ingest.example/1";
    const { captureSentryError } = await freshModule();
    captureException.mockImplementationOnce(() => {
      throw new Error("sdk exploded");
    });
    await expect(captureSentryError(new Error("boom"))).resolves.toBe(false);
  });
});