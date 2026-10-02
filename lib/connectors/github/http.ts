import { ApiError } from "../errors";

/**
 * Shared HTTP boundary for the GitHub connector.
 *
 * Three Group B capabilities need something the connector did not have: the
 * response *headers* (rate-limit budget and `ETag` for conditional requests),
 * and a way to observe a `304 Not Modified` without treating it as a failure.
 * `githubGet` discarded both, so this module owns them once instead of every
 * capability re-implementing its own `fetch` (docs/20 §9.2).
 */

const GITHUB_API = process.env.GITHUB_API_BASE ?? "https://api.github.com";

export function githubApiBase(): string {
  return GITHUB_API;
}

export interface GitHubRawResponse {
  response: Response;
  status: number;
  ok: boolean;
  headers: Headers;
  /**
   * The server confirmed the cached representation is still current. The body is
   * not read, because a 304 has none.
   */
  notModified: boolean;
  /**
   * The request was refused because of a rate limit. GitHub answers both the
   * primary limit and the secondary ones this way, and a secondary limit can
   * arrive with a healthy `x-ratelimit-remaining`, so the status alone is not
   * enough — the caller reads the headers (docs/20 §9.2).
   */
  rateLimited: boolean;
  /** The path does not exist at this ref. A result, not a failure. */
  notFound: boolean;
}

export interface GitHubRequestOptions {
  /** Extra request headers, e.g. `If-None-Match` for a conditional tree read. */
  headers?: Record<string, string>;
}

/**
 * Statuses that are answers rather than faults, and must reach the caller
 * instead of being thrown: a `304` completes a conditional request, a `403` or
 * `429` carries rate-limit headers the budget needs, and a `404` is how a
 * deleted file is discovered.
 */
const NON_THROWING_STATUSES = new Set([304, 403, 404, 429]);

/**
 * Perform a GET against the GitHub API.
 *
 * Statuses in `NON_THROWING_STATUSES` are returned rather than thrown, so the
 * current-state capabilities can act on them. Every other non-2xx status throws
 * `ApiError` exactly as the connector always has, so `friendlyProviderMessage`
 * and `providerDiagnostic` keep working unchanged.
 */
export async function githubRaw(
  path: string,
  token: string,
  options: GitHubRequestOptions = {},
): Promise<GitHubRawResponse> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...options.headers,
    },
  });

  const notModified = res.status === 304;
  if (!res.ok && !NON_THROWING_STATUSES.has(res.status)) {
    const body = await res.text().catch(() => "");
    throw new ApiError(res.status, body);
  }

  return {
    response: res,
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    notModified,
    rateLimited: res.status === 403 || res.status === 429,
    notFound: res.status === 404,
  };
}

/**
 * GET and parse JSON, throwing `ApiError` on any non-2xx status.
 *
 * This is the behaviour the rest of the connector has always had, kept
 * identical here even though `githubRaw` now returns rate-limited and not-found
 * responses: existing callers must not start seeing them as success.
 */
export async function githubGet<T>(path: string, token: string): Promise<T> {
  const raw = await githubRaw(path, token);
  if (!raw.ok) {
    const body = await raw.response.text().catch(() => "");
    throw new ApiError(raw.status, body);
  }
  return (await raw.response.json()) as T;
}
