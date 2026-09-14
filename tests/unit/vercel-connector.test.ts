import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyVercelToken, listVercelProjects } from "@/lib/connectors/vercel";
import { ApiError } from "@/lib/connectors/errors";

const API = "https://api.vercel.com";

interface StubRoute {
  status?: number;
  body?: unknown;
}

interface StubFetch {
  calls: { url: string; headers?: HeadersInit }[];
}

function stubFetch(routes: Record<string, StubRoute>): StubFetch {
  const state: StubFetch = { calls: [] };
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    state.calls.push({ url, headers: init?.headers });
    const prefix = Object.keys(routes).find((p) => url.includes(p));
    const route = prefix ? routes[prefix]! : { status: 404, body: { error: { code: "not_found", message: "no route" } } };
    const status = route.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => route.body ?? {},
      text: async () => JSON.stringify(route.body ?? {}),
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", impl);
  return state;
}

function authHeader(state: StubFetch, index: number): string {
  const headers = state.calls[index]?.headers;
  if (!headers) return "";
  if (headers instanceof Headers) return headers.get("Authorization") ?? "";
  const asRecord = headers as Record<string, string>;
  return asRecord.Authorization ?? JSON.stringify(headers);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const TEAM_LIST = { teams: [{ id: "team_veben", slug: "veben", name: "Veben" }] };

describe("verifyVercelToken", () => {
  it("verifies a full-account token: /v2/teams lists the teams and /v9/projects is not called", async () => {
    const state = stubFetch({
      "/v2/user": { body: { user: { username: "arthur", name: "Arthur" } } },
      "/v2/teams": { body: TEAM_LIST },
    });

    const result = await verifyVercelToken("tok");

    expect(result.login).toBe("arthur");
    expect(result.teams).toEqual([{ id: "team_veben", slug: "veben", name: "Veben" }]);
    expect(state.calls.length).toBe(2);
    expect(state.calls.some((c) => c.url.includes("/v9/projects"))).toBe(false);
    expect(state.calls.every((_, i) => authHeader(state, i).includes("Bearer tok"))).toBe(true);
  });

  it("tolerates a 403 on /v2/user for a full-account token and falls back to the team as login", async () => {
    for (const status of [401, 403, 404]) {
      vi.unstubAllGlobals();
      const state = stubFetch({
        "/v2/user": { status, body: { error: { code: "x" } } },
        "/v2/teams": { body: TEAM_LIST },
      });
      const result = await verifyVercelToken("tok");
      expect(result.teams[0].id).toBe("team_veben");
      expect(result.login).toBe("veben");
      expect(state.calls.length).toBe(2);
    }
  });

  it("tolerates a denied /v2/teams (403) for a team-scoped token and derives the team from /v9/projects", async () => {
    const state = stubFetch({
      "/v2/user": { status: 403, body: { error: { code: "forbidden" } } },
      "/v2/teams": { status: 403, body: { error: { code: "forbidden" } } },
      "/v9/projects": {
        body: { projects: [{ id: "prj_veben", name: "Veben", accountId: "team_scoped_123", accountName: "Veben" }] },
      },
    });

    const result = await verifyVercelToken("tok");

    expect(result.login).toBe("Veben");
    expect(result.teams).toEqual([{ id: "team_scoped_123", slug: "Veben", name: "Veben" }]);
    const projectsCall = state.calls.find((c) => c.url.includes("/v9/projects"));
    expect(projectsCall).toBeDefined();
    expect(projectsCall!.url).not.toContain("teamId");
    expect(projectsCall!.url).not.toContain("slug");
    expect(projectsCall!.url).toContain("limit=100");
    expect(state.calls.length).toBe(3);
    expect(projectsCall!.url).not.toContain("tok");
  });

  it("derives the team when /v2/teams is denied and accountName is absent", async () => {
    stubFetch({
      "/v2/user": { status: 404, body: { error: { code: "not_found" } } },
      "/v2/teams": { status: 404, body: { error: { code: "not_found" } } },
      "/v9/projects": { body: { projects: [{ id: "prj_x", name: "Only Project", accountId: "team_scoped_9" }] } },
    });
    const result = await verifyVercelToken("tok");
    expect(result.teams).toEqual([{ id: "team_scoped_9", slug: "team_scoped_9", name: "team_scoped_9" }]);
  });

  it("succeeds with no teams when the fallback projects list is empty", async () => {
    stubFetch({
      "/v2/user": { status: 403, body: { error: { code: "forbidden" } } },
      "/v2/teams": { status: 403, body: { error: { code: "forbidden" } } },
      "/v9/projects": { body: { projects: [] } },
    });
    const result = await verifyVercelToken("tok");
    expect(result.teams).toEqual([]);
    expect(result.login).toBe("Vercel user");
  });

  it("still rejects a genuinely invalid token when /v9/projects also denies it (403)", async () => {
    const state = stubFetch({
      "/v2/user": { status: 403, body: { error: { code: "forbidden" } } },
      "/v2/teams": { status: 403, body: { error: { code: "forbidden" } } },
      "/v9/projects": { status: 403, body: { error: { code: "forbidden", message: "You do not have permission to access this resource." } } },
    });
    await expect(verifyVercelToken("garbage")).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
    });
    expect(state.calls.some((c) => c.url.includes("/v9/projects"))).toBe(true);
  });

  it("surfaces non-auth errors on /v2/user (429) instead of swallowing them", async () => {
    stubFetch({
      "/v2/user": { status: 429, body: { error: { code: "too_many_requests" } } },
      "/v2/teams": { body: TEAM_LIST },
    });
    await expect(verifyVercelToken("tok")).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
    });
  });

  it("surfaces non-auth errors on /v2/teams (429) instead of swallowing them", async () => {
    stubFetch({
      "/v2/user": { status: 403, body: { error: { code: "forbidden" } } },
      "/v2/teams": { status: 429, body: { error: { code: "too_many_requests" } } },
    });
    await expect(verifyVercelToken("tok")).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
    });
  });
});

describe("listVercelProjects", () => {
  it("passes the team UUID (not the slug) as the teamId query parameter", async () => {
    const state = stubFetch({ "/v9/projects": { body: { projects: [{ id: "prj_veben", name: "Veben" }] } } });

    const projects = await listVercelProjects("tok", "team_a1b2c3d4");

    expect(projects).toEqual([{ id: "prj_veben", name: "Veben" }]);
    const url = state.calls[0].url;
    expect(url).toContain(`teamId=team_a1b2c3d4`);
    expect(url).toContain(`limit=100`);
    expect(url).toContain(`${API}/v9/projects`);
    expect(url).not.toContain("tok");
    expect(authHeader(state, 0)).toBe("Bearer tok");
  });

  it("omits teamId when no team is selected", async () => {
    const state = stubFetch({ "/v9/projects": { body: { projects: [] } } });
    await listVercelProjects("tok");
    expect(state.calls[0].url).not.toContain("teamId");
  });

  it("propagates an invalid-token 401 from the projects endpoint", async () => {
    stubFetch({ "/v9/projects": { status: 401, body: { error: { code: "unauthorized" } } } });
    await expect(listVercelProjects("garbage", "team_veben")).rejects.toBeInstanceOf(ApiError);
  });
});