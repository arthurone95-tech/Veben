/**
 * A hard ceiling on an outbound AI-provider call.
 *
 * Both NVIDIA wrappers - Foundation (`lib/ai/foundation.ts`) and revisions
 * (`lib/ai/revisions.ts`) - are called from inside flows that are contractually
 * flag-only: a capture, a sync, and a webhook must never be held open by a third
 * party. `fetch` alone does not promise that. It has no timeout of its own, so a
 * connection that is accepted and then never answered leaves the promise pending
 * for as long as the provider feels like it. The caller waits on a verdict it
 * cannot use, for work it never needed to do, and "flag-only" stays a comment
 * rather than becoming a property.
 *
 * ## Why the signal and the race are both here
 *
 * `signal` lets a real `fetch` tear the socket down, so the connection is not
 * held open while we sit out the ceiling. The race is what makes the ceiling hold
 * for *any* `fetch` implementation: an injected stub, a polyfill, or a runtime
 * whose fetch ignores the signal would otherwise be unbounded, and a test double
 * is precisely the thing most likely to ignore it. Either mechanism alone leaves
 * a way for the call to hang forever.
 *
 * The timer is cleared on every path out, so a caller that returns normally does
 * not leave a pending handle behind - which in a server process is a leak that
 * only shows up under load.
 */

/**
 * 12 seconds. Long enough for a cold 70B completion on a shared endpoint, short
 * enough that a stuck provider cannot hold a capture open past the point where
 * anyone is still watching it.
 *
 * A Foundation verdict refines one rule against at most a handful of commits, and
 * a revision suggestion is a single short completion. Neither is worth waiting
 * minutes for, and both are safe to lose: the caller degrades to the
 * deterministic answer, which is the whole point of the deterministic-first
 * design.
 */
export const PROVIDER_TIMEOUT_MS = 12_000;

/** Thrown when the ceiling is reached. Carries no provider detail. */
export class ProviderTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`provider_timeout_after_${timeoutMs}ms`);
    this.name = "ProviderTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export interface ProviderFetchOptions {
  /** Injected for tests; defaults to the platform `fetch`. */
  fetchImpl?: typeof fetch;
  /** Overridable for tests. Production uses `PROVIDER_TIMEOUT_MS`. */
  timeoutMs?: number;
}

/**
 * `fetch` with a ceiling, surfacing the ceiling as `ProviderTimeoutError`.
 *
 * Network failures propagate unchanged so each wrapper can map them into its own
 * error vocabulary; only the timeout is decided here, because "we stopped
 * waiting" means the same thing to every provider.
 */
export async function fetchWithProviderTimeout(
  url: string,
  init: RequestInit,
  options: ProviderFetchOptions = {},
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
  const controller = new AbortController();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const ceiling = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // Abort first so the socket is released even though the race has already
      // been decided against us.
      controller.abort();
      reject(new ProviderTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  try {
    // `race` subscribes to both, so the loser's later rejection is handled and
    // never surfaces as an unhandled rejection after the timeout has won.
    return await Promise.race([fetchImpl(url, { ...init, signal: controller.signal }), ceiling]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}