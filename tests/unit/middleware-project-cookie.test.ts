import { describe, expect, it, vi, beforeEach } from "vitest";

/**
 * The last-visited-project cookie is written by middleware.
 *
 * It used to be written from the project-scoped layout, which threw at runtime
 * on every project page ("Cookies can only be modified in a Server Action or
 * Route Handler") because a layout is a render, not a request-scoped writer. These
 * tests pin both halves of the fix: that the write happens, and that it only
 * records plausible project ids.
 */

const getUser = vi.hoisted(() => vi.fn());

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser } }),
}));

/** Minimal stand-in for the parts of NextRequest the middleware touches. */
function makeRequest(pathname: string) {
  const url = new URL(pathname, "https://veben.app");
  return {
    nextUrl: {
      pathname: url.pathname,
      clone: () => new URL(url.toString()),
    },
    cookies: { getAll: () => [] as { name: string; value: string }[], set: () => {} },
  };
}

function cookieNamed(response: { cookies: { getAll(): { name: string; value: string }[] } }, name: string) {
  return response.cookies.getAll().find((c) => c.name === name);
}

async function loadMiddleware() {
  vi.resetModules();
  return import("@/lib/supabase/middleware");
}

const PROJECT_ID = "3f1b7c62-1a4d-4f0e-9c3b-8d2e5a7b1c40";

describe("updateSession: last-visited project cookie", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  });

  it("records the project named in a project-scoped path", async () => {
    const { updateSession } = await loadMiddleware();
    const response = await updateSession(makeRequest(`/projects/${PROJECT_ID}/drift`) as never);

    expect(cookieNamed(response, "veben-project")).toMatchObject({ value: PROJECT_ID });
  });

  it("records the project on the project root too", async () => {
    const { updateSession } = await loadMiddleware();
    const response = await updateSession(makeRequest(`/projects/${PROJECT_ID}`) as never);

    expect(cookieNamed(response, "veben-project")).toMatchObject({ value: PROJECT_ID });
  });

  it("writes nothing for the project directory, which names no project", async () => {
    const { updateSession } = await loadMiddleware();
    const response = await updateSession(makeRequest("/projects") as never);

    expect(cookieNamed(response, "veben-project")).toBeUndefined();
  });

  it("writes nothing for workspace-level paths", async () => {
    const { updateSession } = await loadMiddleware();
    for (const pathname of ["/overview", "/settings", "/history", "/connections"]) {
      const response = await updateSession(makeRequest(pathname) as never);
      expect(cookieNamed(response, "veben-project")).toBeUndefined();
    }
  });

  it("ignores a project segment that is not a uuid", async () => {
    const { updateSession } = await loadMiddleware();
    // The cookie is only a preference and is re-validated on every read, but an
    // arbitrary string should still never be written into a cookie we own.
    const response = await updateSession(makeRequest("/projects/not-a-uuid/drift") as never);

    expect(cookieNamed(response, "veben-project")).toBeUndefined();
  });

  it("does not record a project visit on a redirect away from a protected page", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const { updateSession } = await loadMiddleware();
    const response = await updateSession(makeRequest(`/projects/${PROJECT_ID}`) as never);

    expect(response.headers.get("location")).toContain("/login");
    expect(cookieNamed(response, "veben-project")).toBeUndefined();
  });
});