import { describe, expect, it, vi, beforeEach } from "vitest";

/**
 * Legacy section-first URLs used to carry the project in a query parameter.
 * These tests pin the rule that decides where such a URL lands, because the two
 * cases behave differently on purpose: an explicitly requested project that is
 * not available must not be silently swapped for a different one.
 */

const listWorkspacesAction = vi.hoisted(() => vi.fn());
const listProjectsAction = vi.hoisted(() => vi.fn());
const resolveProjectId = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() => {
  // Shaped like the framework's redirect: it throws, and carries a digest so the
  // target is read back from the recorded call rather than from the error.
  return vi.fn((href: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT: ${href}`), { digest: "NEXT_REDIRECT" });
  });
});

vi.mock("@/lib/actions/workspaces", () => ({ listWorkspacesAction }));
vi.mock("@/lib/actions/projects", () => ({ listProjectsAction }));
vi.mock("@/lib/utils/persisted-project", () => ({ resolveProjectId }));
vi.mock("next/navigation", () => ({ redirect }));

const WORKSPACES = [
  { id: "w1", name: "Personal" },
  { id: "w2", name: "Client work" },
];

const PROJECTS = [
  { id: "p1", name: "Acme" },
  { id: "p2", name: "Globex" },
];

async function freshModule() {
  vi.resetModules();
  return import("@/lib/utils/legacy-redirect");
}

/** Calls the function and returns the redirect target it tried to navigate to. */
async function capturedRedirect(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    const calls = redirect.mock.calls;
    if (calls.length > 0) return calls[calls.length - 1][0] as string;
    throw err;
  }
  throw new Error("expected a redirect");
}

describe("resolveLegacyProjectId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listWorkspacesAction.mockResolvedValue(WORKSPACES);
    listProjectsAction.mockResolvedValue(PROJECTS);
    resolveProjectId.mockResolvedValue("p1");
  });

  it("uses an explicit project that belongs to the requested workspace", async () => {
    const { resolveLegacyProjectId } = await freshModule();
    await expect(resolveLegacyProjectId({ ws: "w2", project: "p2" })).resolves.toBe("p2");
    expect(resolveProjectId).not.toHaveBeenCalled();
  });

  it("refuses to substitute another project when the requested one is not the user's", async () => {
    const { resolveLegacyProjectId } = await freshModule();
    await expect(resolveLegacyProjectId({ ws: "w1", project: "someone-elses" })).resolves.toBeNull();
    // The fallback must not be consulted: the user named a specific project.
    expect(resolveProjectId).not.toHaveBeenCalled();
  });

  it("refuses to guess when the requested workspace is stale", async () => {
    const { resolveLegacyProjectId } = await freshModule();
    await expect(resolveLegacyProjectId({ ws: "w-gone", project: "p1" })).resolves.toBeNull();
    expect(listProjectsAction).not.toHaveBeenCalled();
    expect(resolveProjectId).not.toHaveBeenCalled();
  });

  it("falls back to the remembered project only when no project was named", async () => {
    const { resolveLegacyProjectId } = await freshModule();
    await expect(resolveLegacyProjectId({ ws: "w1" })).resolves.toBe("p1");
    expect(resolveProjectId).toHaveBeenCalledWith(undefined, PROJECTS);
  });

  it("resolves nothing when the user has no workspaces", async () => {
    listWorkspacesAction.mockResolvedValue([]);
    const { resolveLegacyProjectId } = await freshModule();
    await expect(resolveLegacyProjectId({})).resolves.toBeNull();
  });
});

describe("redirectLegacySection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listWorkspacesAction.mockResolvedValue(WORKSPACES);
    listProjectsAction.mockResolvedValue(PROJECTS);
    resolveProjectId.mockResolvedValue("p1");
  });

  it("sends an unavailable explicit project to the directory rather than to a substitute", async () => {
    const { redirectLegacySection } = await freshModule();
    const target = await capturedRedirect(() =>
      redirectLegacySection("/blueprint", { ws: "w1", project: "not-mine" }),
    );
    expect(target).toBe("/projects");
  });

  it("carries only allowlisted record parameters across the redirect", async () => {
    const { redirectLegacySection } = await freshModule();
    const target = await capturedRedirect(() =>
      redirectLegacySection("/blueprint/diff", {
        ws: "w1",
        project: "p1",
        revision: "r7",
        // A crafted `next` must not survive: forwarding it would be an open redirect.
        next: "https://evil.example",
        ws_: "x",
      } as never),
    );
    expect(target).toBe("/projects/p1/blueprint/diff?revision=r7");
  });

  it("preserves a selected inspection id", async () => {
    const { redirectLegacySection } = await freshModule();
    const target = await capturedRedirect(() =>
      redirectLegacySection("/drift/inspect", { ws: "w1", project: "p1", inspection: "i3" }),
    );
    expect(target).toBe("/projects/p1/inspect?inspection=i3");
  });
});