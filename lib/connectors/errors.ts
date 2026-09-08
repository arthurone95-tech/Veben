/**
 * Shared error helpers for external providers. Server actions should never
 * surface raw API response bodies to the client; use `friendlyProviderMessage`
 * to convert failures into user-safe copy.
 */

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(`Provider API ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail.slice(0, 500);
  }
}

const PROVIDER_LABELS: Record<string, string> = {
  github: "GitHub",
  vercel: "Vercel",
  sentry: "Sentry",
};

function isRateLimitLike(detail: string): boolean {
  return /rate limit|rate_limit|too many requests/i.test(detail);
}

/** Convert a thrown provider error into a user-safe message (never leaks API bodies). */
export function friendlyProviderMessage(err: unknown, opts: { provider: string }): string {
  const label = PROVIDER_LABELS[opts.provider.toLowerCase()] ?? opts.provider;

  if (err instanceof ApiError) {
    switch (err.status) {
      case 401:
        return `${label} could not verify your connection. Reconnect it — the token may be expired or revoked.`;
      case 403:
        if (isRateLimitLike(err.detail)) return "Unavailable - API rate limit exceeded.";
        return `Access to this ${label} resource was denied. Reconnect the connection and check that the token has the needed permissions.`;
      case 404:
        return `Not found on ${label} — the repository, project, or organization may not exist or may not be accessible with the current connection.`;
      case 429:
        return "Unavailable - API rate limit exceeded.";
      default:
        if (err.status >= 500) return `${label} is temporarily unavailable. Try again in a moment.`;
        return `Something went wrong while contacting ${label}. Try again.`;
    }
  }

  if (err instanceof Error && isRateLimitLike(err.message)) {
    return "Unavailable - API rate limit exceeded.";
  }
  return `${label} could not be reached right now. Check the connection and try again.`;
}