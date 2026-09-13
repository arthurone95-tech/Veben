import { describe, expect, it } from "vitest";
import { vercelConnector } from "@/lib/connectors/vercel";
import { sentryConnector } from "@/lib/connectors/sentry";

describe("vercelConnector.normalize", () => {
  it("normalizes deployments with a resolved github commit sha", () => {
    const raw = {
      deployments: [
        {
          uid: "dpl_1",
          readyState: "READY",
          target: "production",
          url: "app-acme.vercel.app",
          created: 1700000000000,
          meta: { githubCommitSha: "abc123" },
        },
      ],
    };
    const result = vercelConnector.normalize(raw);
    expect(result.deployments).toHaveLength(1);
    const d = result.deployments![0];
    expect(d.id).toBe("dpl_1");
    expect(d.state).toBe("READY");
    expect(d.environment).toBe("production");
    expect(d.commitSha).toBe("abc123");
    expect(d.url).toBe("https://app-acme.vercel.app");
  });

  it("falls back to empty arrays when provider returns nothing", () => {
    const result = vercelConnector.normalize({ deployments: [] });
    expect(result.deployments).toEqual([]);
  });
});

describe("sentryConnector.normalize", () => {
  it("normalizes error groups and preserves release linkage", () => {
    const raw = {
      errorGroups: [
        {
          release: "abc123",
          issue: { id: 42, title: "TypeError: Cannot read", level: "error", count: 7, status: "unresolved" },
        },
      ],
    };
    const result = sentryConnector.normalize(raw);
    expect(result.errorGroups).toHaveLength(1);
    const g = result.errorGroups![0];
    expect(g.id).toBe("42");
    expect(g.release).toBe("abc123");
    expect(g.eventCount).toBe(7);
  });
});

describe("sentryConnector.normalize · eventCount coercion (Fix 1)", () => {
  it("coerces a string count into the numeric eventCount", () => {
    const raw = { errorGroups: [{ release: null, issue: { id: 1, title: "E", count: "2", status: "unresolved" } }] };
    const result = sentryConnector.normalize(raw);
    expect(result.errorGroups![0].eventCount).toBe(2);
  });

  it("keeps numeric counts working", () => {
    const raw = { errorGroups: [{ release: null, issue: { id: 2, title: "E", count: 9, status: "unresolved" } }] };
    const result = sentryConnector.normalize(raw);
    expect(result.errorGroups![0].eventCount).toBe(9);
  });

  it("safely becomes 0 when the count is missing or null", () => {
    const rawNoCount = { errorGroups: [{ release: null, issue: { id: 3, title: "E", status: "unresolved" } }] };
    const rawNull = { errorGroups: [{ release: null, issue: { id: 4, title: "E", count: null, status: "unresolved" } }] };
    expect(sentryConnector.normalize(rawNoCount).errorGroups![0].eventCount).toBe(0);
    expect(sentryConnector.normalize(rawNull).errorGroups![0].eventCount).toBe(0);
  });
});
