/** Minimal read-only bearer-token API client for token-based connectors (docs/08 §2). */

import { ApiError } from "./errors";

export async function apiGet<T>(
  baseUrl: string,
  path: string,
  token: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  const url = new URL(`${baseUrl}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ApiError(res.status, body);
  }
  return (await res.json()) as T;
}