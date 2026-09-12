import { describe, expect, it } from "vitest";
import seed from "../e2e/support/seed-data.json";

const HEX40 = /^[0-9a-f]{40}$/;

describe("E2E seed data integrity", () => {
  it("uses 40-hex commit SHAs everywhere", () => {
    for (const [key, commits] of Object.entries(seed.commits)) {
      expect(commits.length, key).toBeGreaterThan(0);
      for (const c of commits) {
        expect(seed.commits[key as keyof typeof seed.commits]);
        expect(c.sha.match(HEX40), `bad sha in ${key}: ${c.sha}`).toBeTruthy();
      }
    }
  });

  it("uses distinct SHAs across all repositories", () => {
    const all = Object.values(seed.commits).flat().map((c) => c.sha);
    expect(new Set(all).size).toBe(all.length);
  });

  it("deployment references and release refs point at real commit SHAs", () => {
    const all = new Set(Object.values(seed.commits).flat().map((c) => c.sha));
    for (const dep of Object.values(seed.deployments)) {
      expect(all.has(dep.sha), `deployment sha ${dep.sha}`).toBe(true);
    }
    for (const issue of seed.sentryIssues) {
      expect(all.has(issue.releaseSha)).toBe(true);
    }
  });

  it("uses valid unique workspace/project UUIDs", () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    for (const ws of seed.workspaces) expect(ws.id.match(uuid)?.length, ws.key).toBe(1);
    for (const p of seed.projects) expect(p.id.match(uuid)?.length, p.key).toBe(1);
    const wsIds = seed.workspaces.map((w) => w.id);
    const projectIds = seed.projects.map((p) => p.id);
    expect(new Set(wsIds).size).toBe(wsIds.length);
    expect(new Set(projectIds).size).toBe(projectIds.length);
    for (const p of seed.projects) {
      expect(wsIds).toContain(seed.workspaces.find((w) => w.key === p.workspace)?.id);
    }
  });

  it("every connected project resolves to a repo the mock serves", () => {
    for (const p of seed.projects) {
      if (p.repoUrl) expect(p.repoUrl).toMatch(/^https:\/\/github\.com\/e2e-org\/[a-z-]+-repo$/);
    }
  });

  it("the revision suggestion differs from the locked Blueprint", () => {
    expect(seed.revisionSuggestion.content).not.toBe(seed.blueprintContent);
    expect(seed.revisionSuggestion.reason.length).toBeGreaterThan(10);
  });

  it("mock tokens and provider config are distinct and non-empty", () => {
    const tokens = Object.values(seed.tokens);
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const t of tokens) expect(t.length).toBeGreaterThan(4);
    expect(seed.nvidia.apiKey).toBeTruthy();
    expect(seed.nvidia.path).toMatch(/^\/chat\/completions$/);
    expect(seed.foundationRule).toBe("never commit api keys");
  });
});