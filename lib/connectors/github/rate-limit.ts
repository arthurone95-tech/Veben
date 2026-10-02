/**
 * Rate-limit budgeting for GitHub reads.
 *
 * The project had no `x-ratelimit` reading, no `Retry-After` handling and no
 * backoff anywhere (docs/20 §3.1). A verification pass that walks a tree and
 * then reads N candidate files could exhaust the budget and, worse, keep
 * hammering GitHub while doing it. The rule this module enforces is the one the
 * rest of the Foundation work depends on: an exhausted or exhausted-soon budget
 * is a *stop* signal that becomes `inconclusive`, never a licence to keep
 * trying and never a clean result.
 */

export interface GitHubRateLimitState {
  limit: number | null;
  remaining: number | null;
  /** Unix seconds at which the window resets. */
  resetEpochSeconds: number | null;
  /** `Retry-After` in seconds, when the server sent one. */
  retryAfterSeconds: number | null;
}

function readInt(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(value) ? value : null;
}

function readSeconds(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number.parseFloat(raw.trim());
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Read the rate-limit headers GitHub sends on every response.
 *
 * Secondary rate limits do not use `x-ratelimit-*`; they answer with a bare
 * `403` plus `Retry-After`, and sometimes with an `x-ratelimit-remaining` that
 * still looks healthy. That is why the *presence* of `Retry-After` on a failure
 * is treated as a rate-limit signal even when the counters look fine.
 */
export function parseRateLimitState(headers: Headers): GitHubRateLimitState {
  return {
    limit: readInt(headers, "x-ratelimit-limit"),
    remaining: readInt(headers, "x-ratelimit-remaining"),
    resetEpochSeconds: readInt(headers, "x-ratelimit-reset"),
    retryAfterSeconds: readSeconds(headers, "retry-after"),
  };
}

export type RateLimitReason = "pass_budget_exhausted" | "remaining_too_low" | "deferred_by_server";

/**
 * A read was not made because the budget or the server said not to.
 *
 * The message intentionally contains "rate limit" so the existing
 * `friendlyProviderMessage` and `providerDiagnostic` helpers classify it as a
 * rate-limit failure without needing to know about this type.
 */
export class GitHubRateLimitedError extends Error {
  readonly reason: RateLimitReason;
  /** Epoch seconds when the window resets, when GitHub told us. */
  readonly resetEpochSeconds: number | null;

  constructor(reason: RateLimitReason, resetEpochSeconds: number | null = null) {
    super(`GitHub rate limit stopped this read (${reason}).`);
    this.name = "GitHubRateLimitedError";
    this.reason = reason;
    this.resetEpochSeconds = resetEpochSeconds;
  }
}

export function isRateLimited(err: unknown): err is GitHubRateLimitedError {
  return err instanceof GitHubRateLimitedError;
}

export interface GitHubRequestBudgetOptions {
  /**
   * Hard cap on requests made by one verification pass. Reaching it makes the
   * pass report `inconclusive` (docs/20 §9.2 "per-pass cap on content reads").
   */
  maxRequests: number;
  /**
   * Refuse to start a request when the server says at most this many calls
   * remain. A one-call margin is the default so the *last* allowed request can
   * still succeed instead of being spent discovering the window is closed.
   */
  minRemaining?: number;
  /**
   * Longest single backoff the caller is willing to wait inside one request.
   * A `Retry-After` longer than this is not slept through: the pass gives up
   * and reports `inconclusive` instead of holding a request open.
   */
  maxWaitMs?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const DEFAULT_MIN_REMAINING = 1;
const DEFAULT_MAX_WAIT_MS = 2_000;
/**
 * One retry. A default of zero would make the backoff machinery unreachable in
 * practice, and a second limit is not worth holding a request for.
 */
const DEFAULT_MAX_RETRIES = 1;

export class GitHubRequestBudget {
  private readonly maxRequests: number;
  private readonly minRemaining: number;
  private readonly maxWaitMs: number;
  readonly maxRetries: number;  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  private spent = 0;
  private retries = 0;
  private state: GitHubRateLimitState = {
    limit: null,
    remaining: null,
    resetEpochSeconds: null,
    retryAfterSeconds: null,
  };

  constructor(options: GitHubRequestBudgetOptions) {
    this.maxRequests = options.maxRequests;
    this.minRemaining = options.minRemaining ?? DEFAULT_MIN_REMAINING;
    this.maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    this.now = options.now ?? (() => Date.now());
  }

  /** Requests charged to this pass so far. */
  get requests(): number {
    return this.spent;
  }

  get limit(): number | null {
    return this.state.limit;
  }

  /** Calls the server says are left, or null when GitHub did not say. */
  get remaining(): number | null {
    return this.state.remaining;
  }

  get exhausted(): boolean {
    return this.spent >= this.maxRequests;
  }

  /** Fold one response's headers into the budget's view. */
  observe(headers: Headers): void {
    this.state = parseRateLimitState(headers);
  }

  observeState(state: GitHubRateLimitState): void {
    this.state = state;
  }

  /**
   * Throw unless a further request is allowed. Called before every request so a
   * stopped pass never spends a request proving it should not have run.
   */
  assertAllowed(): void {
    if (this.exhausted) {
      throw new GitHubRateLimitedError("pass_budget_exhausted", this.state.resetEpochSeconds);
    }
    if (this.state.remaining !== null && this.state.remaining <= this.minRemaining) {
      throw new GitHubRateLimitedError("remaining_too_low", this.state.resetEpochSeconds);
    }
  }

  /** Count one request. Callers charge before the fetch, never after success. */
  charge(): void {
    this.spent += 1;
  }

  /**
   * How long to wait before retrying after a rate-limited response, or 0 when
   * the request may be retried immediately.
   *
   * `Retry-After` wins over the window reset, because it is the shorter and more
   * specific instruction. A wait longer than `maxWaitMs` returns `null`, which
   * the caller must treat as "give up and report inconclusive" rather than
   * sleeping.
   */
  backoffMs(): number | null {
    let ms: number | null = null;
    if (this.state.retryAfterSeconds !== null) {
      ms = this.state.retryAfterSeconds * 1_000;
    } else if (this.state.resetEpochSeconds !== null) {
      ms = this.state.resetEpochSeconds * 1_000 - this.now();
    }
    if (ms === null) return 0;
    if (ms <= 0) return 0;
    if (ms > this.maxWaitMs) return null;
    return ms;
  }

  /**
   * Handle a rate-limited response: back off and retry while the wait is
   * affordable, otherwise rethrow so the pass reports `inconclusive`.
   *
   * `maxRetries` counts retries, not requests. Conflating the two would make a
   * budget of one request unable to retry at all, which is the opposite of what
   * a backoff is for.
   */
  async absorbRateLimited(headers: Headers): Promise<void> {
    this.observe(headers);
    const wait = this.backoffMs();
    if (wait === null || this.retries >= this.maxRetries) {
      throw new GitHubRateLimitedError("deferred_by_server", this.state.resetEpochSeconds);
    }
    this.retries += 1;
    if (wait > 0) await this.sleep(wait);
  }
}
