/**
 * Single sanitizer for a failure message that will be stored or displayed.
 *
 * Foundation scan failures and GitHub commit-detail failures are surfaced to
 * callers and persisted on diagnostics, so their text must never carry bearer
 * tokens or diff content. Every such message goes through here so redaction
 * cannot drift between call sites.
 *
 * Diffs, file contents, and credential values are never passed in at all; this
 * only bounds and redacts what a thrown `Error` happened to contain.
 */
export const SAFE_FAILURE_MESSAGE_MAX = 200;

// The token class must include every character GitHub and NVIDIA tokens can
// contain. Leaving `_` out redacted only the first segment of a token such as
// `Bearer super_secret_token_xyz`, which is a leak that still looks redacted.
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

export function safeFailureMessage(error: unknown, fallback = "unknown failure"): string {
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/\s+/g, " ")
      .replace(BEARER_TOKEN, "Bearer [REDACTED]")
      .trim()
      .slice(0, SAFE_FAILURE_MESSAGE_MAX) || fallback
  );
}
