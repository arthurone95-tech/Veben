import { describe, expect, it } from "vitest";
import { ApiError, friendlyProviderMessage, providerDiagnostic } from "@/lib/connectors/errors";

const RATE_LIMIT_COPY = "Unavailable - API rate limit exceeded.";

describe("friendlyProviderMessage", () => {
  it("maps 429 to the approved rate-limit copy without leaking bodies", () => {
    const msg = friendlyProviderMessage(new ApiError(429, `{"error":{"message":"Too many requests"}}`), { provider: "github" });
    expect(msg).toBe(RATE_LIMIT_COPY);
  });

  it("detects rate limiting inside a 403 body", () => {
    const msg = friendlyProviderMessage(
      new ApiError(403, "API rate limit exceeded for user. Retry after 60 seconds."),
      { provider: "vercel" },
    );
    expect(msg).toBe(RATE_LIMIT_COPY);
  });

  it("maps 401 to a reconnect hint", () => {
    const msg = friendlyProviderMessage(new ApiError(401, "Bad credentials"), { provider: "github" });
    expect(msg).toContain("Reconnect");
    expect(msg).not.toContain("Bad credentials");
  });

  it("maps 404 without leaking the raw API response", () => {
    const msg = friendlyProviderMessage(new ApiError(404, "Not Found: repository gone"), { provider: "sentry" });
    expect(msg).toContain("Not found");
    expect(msg).not.toContain("repository gone");
  });

  it("maps 5xx to a temporary-unavailable copy", () => {
    const msg = friendlyProviderMessage(new ApiError(503, "Service Unavailable"), { provider: "vercel" });
    expect(msg).toContain("temporarily unavailable");
  });

  it("uses the correct provider label", () => {
    expect(friendlyProviderMessage(new ApiError(500, ""), { provider: "sentry" })).toContain("Sentry");
    expect(friendlyProviderMessage(new ApiError(500, ""), { provider: "github" })).toContain("GitHub");
  });

  it("detects rate limiting on a generic error message", () => {
    const msg = friendlyProviderMessage(new Error("API rate limit exceeded"), { provider: "vercel" });
    expect(msg).toBe(RATE_LIMIT_COPY);
  });

  it("never leaks an internal error message to the client", () => {
    const msg = friendlyProviderMessage(new Error("pg: password authentication failed for user postgres"), { provider: "github" });
    expect(msg).not.toContain("pg:");
    expect(msg).not.toContain("password");
  });

  it("exposes the provider name for unknown/generic failures", () => {
    const msg = friendlyProviderMessage(new Error("boom"), { provider: "github" });
    expect(msg).toContain("GitHub");
  });
});

describe("ApiError", () => {
  it("caps detail length", () => {
    const err = new ApiError(400, "x".repeat(2000));
    expect(err.detail.length).toBe(500);
    expect(err.status).toBe(400);
  });
});

describe("providerDiagnostic (Fix 3)", () => {
  it("preserves provider, operation, and HTTP status for an ApiError", () => {
    const diag = providerDiagnostic(new ApiError(403, "Access denied for resource"), {
      provider: "sentry",
      operation: "fetchData",
    });
    expect(diag.provider).toBe("Sentry");
    expect(diag.operation).toBe("fetchData");
    expect(diag.status).toBe(403);
    expect(diag.message).toContain("Access denied for resource");
    expect(typeof diag.capturedAt).toBe("string");
  });

  it("redacts bearer-token material from the diagnostic message", () => {
    const diag = providerDiagnostic(new ApiError(401, "Authorization: Bearer super_secret_token_xyz rejected"), {
      provider: "sentry",
      operation: "fetchData",
    });
    expect(diag.message).not.toContain("super_secret_token_xyz");
    expect(diag.message).toContain("Bearer [REDACTED]");
  });

  it("keeps status null for non-HTTP errors but preserves the message", () => {
    const diag = providerDiagnostic(new Error("Invalid input mapping failed"), {
      provider: "sentry",
      operation: "normalize",
    });
    expect(diag.status).toBeNull();
    expect(diag.message).toBe("Invalid input mapping failed");
  });

  it("truncates long messages to a bounded length", () => {
    const diag = providerDiagnostic(new Error("x".repeat(5000)), { provider: "sentry", operation: "normalize" });
    expect(diag.message.length).toBeLessThanOrEqual(300);
  });
});