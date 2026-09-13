import { beforeEach, describe, expect, it, vi } from "vitest";
import { sentryConnector } from "@/lib/connectors/sentry";

const { apiGetMock } = vi.hoisted(() => {
  const apiGetMock = vi.fn();
  return { apiGetMock };
});

vi.mock("@/lib/connectors/http", () => ({
  apiGet: apiGetMock,
}));

const TOKEN = "sntry_test_diag_none";

function releasesOf(raw: unknown): (string | null)[] {
  return (raw as { errorGroups: { release: string | null }[] }).errorGroups.map((g) => g.release);
}

function issuePaths(instances: unknown[][]): string[] {
  return instances.map((args) => args[1] as string);
}

beforeEach(() => {
  apiGetMock.mockReset();
});

describe("sentryConnector.fetchData · release resolution (Fix 2)", () => {
  it("prefers lastRelease.version over firstRelease.version from the list payload", async () => {
    apiGetMock.mockResolvedValue([
      { id: 1, title: "E", count: "2", lastRelease: { version: "last-sha" }, firstRelease: { version: "first-sha" } },
    ]);

    const raw = await sentryConnector.fetchData({ accessToken: TOKEN, org: "veben", project: "web" });

    expect(releasesOf(raw)).toEqual(["last-sha"]);
    expect(apiGetMock).toHaveBeenCalledTimes(1);
    const paths = issuePaths(apiGetMock.mock.calls);
    expect(paths[0]).toBe("/projects/veben/web/issues/");
    expect(paths.some((p) => p.includes("releases/latest"))).toBe(false);
  });

  it("uses firstRelease.version when lastRelease is unavailable", async () => {
    apiGetMock.mockResolvedValue([
      { id: 2, title: "E2", count: 5, lastRelease: null, firstRelease: { version: "first-sha" } },
    ]);

    const raw = await sentryConnector.fetchData({ accessToken: TOKEN, org: "veben", project: "web" });

    expect(releasesOf(raw)).toEqual(["first-sha"]);
    expect(apiGetMock).toHaveBeenCalledTimes(1);
  });

  it("never calls the obsolete /releases/latest/ endpoint for normal normalization", async () => {
    apiGetMock.mockResolvedValue([
      { id: 3, title: "E3", count: "2", lastRelease: { version: "v1" }, firstRelease: { version: "v0" } },
      { id: 4, title: "E4", count: 1, lastRelease: null, firstRelease: { version: "v0" } },
    ]);

    const raw = await sentryConnector.fetchData({ accessToken: TOKEN, org: "veben", project: "web" });

    expect(releasesOf(raw)).toEqual(["v1", "v0"]);
    const paths = issuePaths(apiGetMock.mock.calls);
    expect(paths.some((p) => p.includes("releases/latest"))).toBe(false);
    expect(paths.some((p) => /^\/issues\/\d+\/$/.test(p))).toBe(false);
    expect(apiGetMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the single-issue payload only when the list lacks release info", async () => {
    apiGetMock
      .mockResolvedValueOnce([{ id: 5, title: "E5", count: "2", lastRelease: null, firstRelease: null }])
      .mockResolvedValueOnce({ id: 5, lastRelease: { version: "detail-sha" } });

    const raw = await sentryConnector.fetchData({ accessToken: TOKEN, org: "veben", project: "web" });

    expect(releasesOf(raw)).toEqual(["detail-sha"]);
    expect(apiGetMock).toHaveBeenCalledTimes(2);
    expect(issuePaths(apiGetMock.mock.calls)).toContain("/issues/5/");
  });

  it("resolves to null when no release information is available anywhere", async () => {
    apiGetMock
      .mockResolvedValueOnce([{ id: 6, title: "E6", count: "2" }])
      .mockResolvedValueOnce({ id: 6 });

    const raw = await sentryConnector.fetchData({ accessToken: TOKEN, org: "veben", project: "web" });

    expect(releasesOf(raw)).toEqual([null]);
  });
});