/**
 * Fail-safe, gated Sentry report helper (docs/16 §7, M3).
 *
 * - Inert until SENTRY_DSN (server) or NEXT_PUBLIC_SENTRY_DSN (client bundle)
 *   is configured.
 * - Never throws; a monitoring failure must not affect the caller.
 * - Context values whose keys look sensitive are redacted before capture so
 *   inner errors never leak tokens or secrets into Sentry.
 */

type CapturedContext = Record<string, unknown>;

const SENSITIVE_KEY_FRAGMENTS = [
  "token",
  "secret",
  "password",
  "passwd",
  "authorization",
  "api key",
  "api_key",
  "apikey",
  "cookie",
  "credential",
  "key",
  "dsn",
  "database_url",
  "databaseurl",
];

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => lower.includes(fragment));
}

function sanitizeContext(context: CapturedContext): CapturedContext {
  const out: CapturedContext = {};
  for (const [key, value] of Object.entries(context)) {
    out[key] = isSensitiveKey(key) ? "[redacted]" : value;
  }
  return out;
}

let enabled: boolean | null = null;

function isEnabled(): boolean {
  if (enabled !== null) return enabled;
  const dsn = `${process.env.SENTRY_DSN ?? ""}${process.env.NEXT_PUBLIC_SENTRY_DSN ?? ""}`.trim();
  enabled = dsn.length > 0;
  return enabled;
}

export function resetMonitoringStateForTests(): void {
  enabled = null;
}

/**
 * Report an error to Sentry with a safe, redacted context object. Returns true
 * when the error was handed to Sentry, false when monitoring is off or the
 * SDK call failed. Never throws.
 */
export async function captureSentryError(
  error: unknown,
  context: CapturedContext = {},
): Promise<boolean> {
  try {
    if (!isEnabled()) return false;
    const { captureException } = await import("@sentry/nextjs");
    captureException(error instanceof Error ? error : new Error(String(error)), {
      extra: sanitizeContext(context),
    });
    return true;
  } catch {
    return false;
  }
}