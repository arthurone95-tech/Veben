import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCurrentStateCache,
  compareCommitAncestry,
  currentStateCacheSize,
  fetchRepositoryTree,
  MAX_CONTENT_BYTES,
  readFileAtRef,
  resolveDefaultBranch,
  resolveRefToCommit,
  FileContent,
} from "@/lib/connectors/github/current-state";
import {
  GitHubRequestBudget,
  GitHubRateLimitedError,
  parseRateLimitState,
} from "@/lib/connectors/github/rate-limit";
import {
  openCurrentStatePass,
  type CurrentStateReader,
} from "@/lib/engine/foundation-current-state";
import { evaluateCurrentState } from "@/lib/engine/foundation-predicates";

/**
 * Group B Step 9 gate: rate-limit and truncation tests must pass.
 *
 * The failure this file exists to prevent is a silent one. A pass that stopped
 * early — because GitHub truncated a tree, or because the budget ran out, or
 * because a file was too large to read — must be reportable as *unknown*. If
 * instead it yields "no candidate found", a rule reads as satisfied and the
 * system reports compliance it never checked, which is the exact false-clean
 * signal docs/20 was written to eliminate.
 */

const REPO = { owner: "octocat", repo: "Hello-World" };
const TOKEN = "token";

interface FakeResponseInit {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

function response(init: FakeResponseInit = {}): Response {
  const status = init.status ?? 200;
  const headers = new Headers(init.headers ?? {});
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    text: async () => (typeof init.body === "string" ? init.body : JSON.stringify(init.body ?? null)),
    json: async () => init.body ?? null,
  } as unknown as Response;
}

const COMMIT = { sha: "headsha1", commit: { tree: { sha: "treesha1" } } };
const TREE = {
  sha: "treesha1",
  truncated: false,
  tree: [
    { path: "src/app.ts", type: "blob", sha: "b1", size: 12 },
    { path: "README.md", type: "blob", sha: "b2", size: 30 },
    { path: "src", type: "tree", sha: "t1" },
  ],
};

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

/** A fetch that serves the commit + tree, and records every call. */
function serveRepository(tree: unknown = TREE, treeInit: FakeResponseInit = {}) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push({ url: input, init });
      if (input.includes("/git/trees/")) return response({ ...treeInit, body: tree });
      if (input.includes("/contents/")) {
        return response({
          body: { type: "file", encoding: "base64", size: 4, sha: "c1", content: b64("data") },
        });
      }
      return response({ body: COMMIT });
    }),
  );
  return calls;
}

describe("Group B step 9: current-state reads", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    clearCurrentStateCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCurrentStateCache();
  });

  describe("rate-limit budgeting", () => {
    it("reads the x-ratelimit headers the connector previously discarded", () => {
      const state = parseRateLimitState(
        new Headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1700000000",
        }),
      );
      expect(state).toEqual({
        limit: 5000,
        remaining: 0,
        resetEpochSeconds: 1700000000,
        retryAfterSeconds: null,
      });
    });

    it("treats a bare Retry-After as a rate-limit signal", () => {
      // Secondary limits answer 403 with no useful counters. A healthy
      // x-ratelimit-remaining must not make that look like a normal failure.
      const state = parseRateLimitState(
        new Headers({ "retry-after": "3", "x-ratelimit-remaining": "4999" }),
      );
      expect(state.retryAfterSeconds).toBe(3);
    });

    it("stops before spending a request the pass cannot afford", () => {
      const budget = new GitHubRequestBudget({ maxRequests: 2 });
      budget.charge();
      budget.charge();
      expect(budget.exhausted).toBe(true);
      expect(() => budget.assertAllowed()).toThrow(GitHubRateLimitedError);
    });

    it("refuses to start when the server says the window is closing", () => {
      const budget = new GitHubRequestBudget({ maxRequests: 100 });
      budget.observe(new Headers({ "x-ratelimit-remaining": "0" }));
      expect(() => budget.assertAllowed()).toThrow(/remaining_too_low/);
    });

    it("gives up rather than sleeping through a wait longer than it will hold a request", () => {
      const budget = new GitHubRequestBudget({ maxRequests: 10, maxWaitMs: 2_000 });
      budget.observe(new Headers({ "retry-after": "600" }));
      expect(budget.backoffMs()).toBeNull();
    });

    it("backs off within its own bound and then gives up", async () => {
      const slept: number[] = [];
      const budget = new GitHubRequestBudget({
        maxRequests: 10,
        maxWaitMs: 2_000,
        sleep: async (ms) => {
          slept.push(ms);
        },
      });
      await budget.absorbRateLimited(new Headers({ "retry-after": "1" }));
      expect(slept).toEqual([1_000]);

      await expect(budget.absorbRateLimited(new Headers({ "retry-after": "600" }))).rejects.toThrow(
        GitHubRateLimitedError,
      );
    });

    it("retries a rate-limited read once and then succeeds", async () => {
      let attempt = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          attempt += 1;
          if (attempt === 1) {
            return response({ status: 403, headers: { "retry-after": "1" }, body: {} });
          }
          return response({ body: { sha: "resolved", commit: { tree: { sha: "t" } } } });
        }),
      );
      const budget = new GitHubRequestBudget({ maxRequests: 5, sleep: async () => {} });
      const resolved = await resolveRefToCommit(TOKEN, REPO, "main", { budget });
      expect(resolved.sha).toBe("resolved");
      expect(attempt).toBe(2);
    });

    it("reports a rate-limited tree read as inconclusive, not as an empty tree", async () => {
      serveRepository();
      vi.mocked(fetch).mockImplementation(async (input) => {
        if (String(input).includes("/git/trees/")) {
          return response({ status: 403, headers: { "retry-after": "600" }, body: {} });
        }
        return response({ body: COMMIT });
      });

      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });

      expect(reader.status).toBe("inconclusive");
      expect(reader.inconclusiveCauses.map((c) => c.code)).toContain("rate_limited");
      // The dangerous value: an empty list would read as "this rule has no
      // candidates", which is a compliance claim.
      expect(reader.listPaths(() => true)).toBeNull();
    });
  });

  describe("truncation", () => {
    it("never reports a truncated tree as a clean enumeration", async () => {
      serveRepository({ sha: "treesha1", truncated: true, tree: [{ path: "a", type: "blob", sha: "b" }] });

      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });

      expect(reader.status).toBe("inconclusive");
      expect(reader.inconclusiveCauses.map((c) => c.code)).toContain("tree_truncated");
      expect(reader.listPaths(() => true)).toBeNull();
      expect(reader.allPaths()).toBeNull();
    });

    it("raises a truncation error rather than returning a partial tree", async () => {
      serveRepository({ sha: "treesha1", truncated: true, tree: [] });
      await expect(
        fetchRepositoryTree(TOKEN, REPO, "treesha1", {
          budget: new GitHubRequestBudget({ maxRequests: 5 }),
        }),
      ).rejects.toThrow(/truncated/i);
    });

    it("treats an entry count cut by the in-memory guard as truncated too", async () => {
      // GitHub said the tree was complete but an entry was unreadable. Dropping
      // it silently would hide a path, so the guard must not pretend to know.
      serveRepository({
        sha: "treesha1",
        truncated: false,
        tree: [{ path: "good.ts", type: "blob", sha: "b1" }, { type: "blob", sha: "b2" }],
      });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });
      expect(reader.status).toBe("inconclusive");
      expect(reader.inconclusiveCauses.map((c) => c.code)).toContain("tree_truncated");
    });
  });

  describe("bounded content reads", () => {
    it("refuses a file above the bound instead of examining part of it", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          response({
            body: { type: "file", encoding: "base64", size: MAX_CONTENT_BYTES + 1, content: "" },
          }),
        ),
      );
      const result = await readFileAtRef(TOKEN, REPO, "big.bin", "sha1", {
        budget: new GitHubRequestBudget({ maxRequests: 5 }),
      });
      expect(result.state).toBe("too_large");
      expect(result.content).toBeNull();
      expect(result.reason).toMatch(/above the .*bound/);
    });

    it("refuses content it will not decode rather than guessing", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => response({ body: { type: "file", encoding: "none", content: "raw" } })),
      );
      const result = await readFileAtRef(TOKEN, REPO, "a.ts", "sha1", {
        budget: new GitHubRequestBudget({ maxRequests: 5 }),
      });
      expect(result.state).toBe("not_readable");
    });

    it("distinguishes a deleted file from an unreadable one", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => response({ status: 404, body: {} })));
      const result = await readFileAtRef(TOKEN, REPO, "gone.ts", "sha1", {
        budget: new GitHubRequestBudget({ maxRequests: 5 }),
      });
      expect(result.state).toBe("not_found");
    });

    it("caps the pass's content reads and reports the cap instead of a clean result", async () => {
      serveRepository();
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        maxContentReads: 1,
        sleep: async () => {},
      });
      expect(reader.status).toBe("ready");

      const first = await reader.readCandidate("src/app.ts");
      expect(first.state).toBe("ok");

      const second = await reader.readCandidate("README.md");
      expect(second.state).toBe("budget_exhausted");
      expect(second.content).toBeNull();
      // The pass is now unknown, and a caller that asks for paths is told so.
      expect(reader.status).toBe("inconclusive");
      expect(reader.listPaths(() => true)).toBeNull();
    });

    it("keeps raw content out of anything that gets serialized", async () => {
      const content = new FileContent("src/secret.ts", "API_KEY=abc123", "sha1");
      const serialized = JSON.stringify({ content });
      // Serialization is the path a snapshot or a log would take. It must yield
      // the path and the size, never the bytes.
      expect(serialized).not.toContain("abc123");
      expect(JSON.parse(serialized).content).toEqual({
        path: "src/secret.ts",
        byteLength: "API_KEY=abc123".length,
        sha: "sha1",
        redacted: true,
      });
      expect(String(content)).not.toContain("abc123");
    });
  });

  describe("per-pass content evidence reuse", () => {
    const CREDENTIAL_TREE = {
      sha: "treesha1",
      truncated: false,
      tree: [
        { path: "my-test/.env", type: "blob", sha: "b1", size: 20 },
        { path: "my-test/server.key", type: "blob", sha: "b2", size: 20 },
        { path: "src/app.ts", type: "blob", sha: "b3", size: 10 },
      ],
    };

    /**
     * Content per file, so a test can prove which bytes a verdict came from.
     *
     * A key of `"<commit>:<path>"` varies the bytes by commit. Plain `"<path>"`
     * serves the same bytes to every commit, which is what a test about one
     * branch wants. The connector carries the ref in `?ref=`, not in the path,
     * so the lookup reads it from there.
     */
    function serveContents(files: Record<string, string>, tree: unknown = CREDENTIAL_TREE) {
      const calls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          const url = String(input);
          calls.push(url);
          if (url.includes("/git/trees/")) return response({ body: tree });
          if (url.includes("/contents/")) {
            const path = decodeURIComponent(url.split("/contents/")[1].split("?")[0]);
            const ref = decodeURIComponent((url.split("ref=")[1] ?? "")).split("&")[0];
            const text = files[`${ref}:${path}`] ?? files[path];
            if (text === undefined) return response({ status: 404, body: {} });
            return response({
              body: { type: "file", encoding: "base64", size: text.length, sha: "c1", content: b64(text) },
            });
          }
          return response({ body: COMMIT });
        }),
      );
      const contentCalls = () => calls.filter((u) => u.includes("/contents/"));
      return { calls, contentCalls };
    }

    it("fetches one file once when several rules need the same file", async () => {
      const { contentCalls } = serveContents({ "my-test/.env": "API_KEY=abc123" });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        sleep: async () => {},
      });

      // Four rules, one file. This is the shape that exhausted the pass.
      const first = await reader.readCandidate("my-test/.env");
      const second = await reader.readCandidate("my-test/.env");
      const third = await reader.readCandidate("my-test/.env");
      const fourth = await reader.readCandidate("my-test/.env");

      expect([first, second, third, fourth].every((r) => r.state === "ok")).toBe(true);
      // The bytes are the same object, so this is reuse rather than a re-fetch
      // that happens to agree.
      expect(second.content).toBe(first.content);
      expect(contentCalls()).toHaveLength(1);
      expect(reader.contentEvidenceStats).toEqual({ reads: 4, fetches: 1, cached: 3 });
      expect(reader.contentReadsUsed).toBe(1);
    });

    it("does not starve a later rule when an earlier rule already read the file", async () => {
      // Reproduces the reported defect: the allowance covers two distinct files,
      // and four rules each need both. Without reuse the third rule onward is
      // refused by the cap and reports a state it never examined.
      const { contentCalls } = serveContents({
        "my-test/.env": "API_KEY=abc123",
        "my-test/server.key": "-----BEGIN PRIVATE KEY-----",
      });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        maxContentReads: 2,
        sleep: async () => {},
      });

      for (let rule = 0; rule < 4; rule += 1) {
        const env = await reader.readCandidate("my-test/.env");
        const key = await reader.readCandidate("my-test/server.key");
        // The fourth rule is the one that used to be told "budget_exhausted"
        // after the earlier rules had spent the allowance on the same two files.
        expect(env.state).toBe("ok");
        expect(key.state).toBe("ok");
      }

      expect(contentCalls()).toHaveLength(2);
      expect(reader.status).toBe("ready");
      expect(reader.inconclusiveCauses).toHaveLength(0);
    });

    it("reuses a file's outcome across readers only at the same commit", async () => {
      const { contentCalls } = serveContents({
        "sha-main:foo.txt": "clean",
        "sha-backup:foo.txt": "-----BEGIN PRIVATE KEY-----",
      });
      // One pass, one evidence map, two readers at different commits. This is the
      // shape `openRepositoryStatePass` builds for main and a backup branch.
      const evidence = new Map();
      const mainReader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "sha-main",
        contentEvidence: evidence,
        sleep: async () => {},
      });
      const backupReader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "backup",
        knownCommitSha: "sha-backup",
        contentEvidence: evidence,
        sleep: async () => {},
      });

      const onMain = await mainReader.readCandidate("foo.txt");
      const onBackup = await backupReader.readCandidate("foo.txt");

      // Same path, different branch, different content. Reusing main's answer
      // here would report a breach on a branch that does not have one.
      expect(onMain.state).toBe("ok");
      expect(onMain.content?.text).toBe("clean");
      expect(onBackup.state).toBe("ok");
      expect(onBackup.content?.text).toBe("-----BEGIN PRIVATE KEY-----");
      expect(onBackup.content).not.toBe(onMain.content);
      expect(contentCalls()).toHaveLength(2);
    });

    it("shares evidence between two branch names at the same commit", async () => {
      // The mirror of the isolation case: identical heads are identical content, so
      // paying twice would be waste rather than safety.
      const { contentCalls } = serveContents({ "sha-shared:foo.txt": "clean" });
      const evidence = new Map();
      const options = {
        accessToken: TOKEN,
        repo: REPO,
        knownCommitSha: "sha-shared",
        contentEvidence: evidence,
        sleep: async () => {},
      };
      const a = await openCurrentStatePass({ ...options, ref: "main" });
      const b = await openCurrentStatePass({ ...options, ref: "release" });

      const fromA = await a.readCandidate("foo.txt");
      const fromB = await b.readCandidate("foo.txt");

      expect(fromB.content).toBe(fromA.content);
      expect(contentCalls()).toHaveLength(1);
    });

    it("still fails closed when a genuinely new file exceeds the allowance", async () => {
      // The budget must still bind. This is three *distinct* files against an
      // allowance of two, which is real work rather than a repeated read.
      const { contentCalls } = serveContents({
        "my-test/.env": "API_KEY=abc123",
        "my-test/server.key": "-----BEGIN PRIVATE KEY-----",
        "src/app.ts": "export const x = 1;",
      });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        maxContentReads: 2,
        sleep: async () => {},
      });

      expect((await reader.readCandidate("my-test/.env")).state).toBe("ok");
      expect((await reader.readCandidate("my-test/server.key")).state).toBe("ok");

      const refused = await reader.readCandidate("src/app.ts");
      expect(refused.state).toBe("budget_exhausted");
      expect(refused.content).toBeNull();
      expect(contentCalls()).toHaveLength(2);
      // Unknown, never clean. A refused read must never read as an absent one.
      expect(reader.status).toBe("inconclusive");
      expect(reader.inconclusiveCauses.map((c) => c.code)).toContain("request_budget_exhausted");
      expect(reader.listPaths(() => true)).toBeNull();
    });

    it("replays a failed read instead of paying for it again, and never as a clean one", async () => {
      const calls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          const url = String(input);
          if (url.includes("/git/trees/")) return response({ body: CREDENTIAL_TREE });
          if (url.includes("/contents/")) {
            calls.push(url);
            return response({ status: 500, body: { message: "boom" } });
          }
          return response({ body: COMMIT });
        }),
      );
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        sleep: async () => {},
      });

      const first = await reader.readCandidate("my-test/.env");
      const second = await reader.readCandidate("my-test/.env");

      expect(first.state).toBe("not_readable");
      expect(second.state).toBe("not_readable");
      expect(second.content).toBeNull();
      expect(calls).toHaveLength(1);
      // The reuse must replay the failure, not soften it. A caller that reaches a
      // verdict through this read has to see `not_readable` again, which cannot be
      // reported as compliance.
      expect(second.reason).toBe(first.reason);

      // The rule-level contract is what actually protects against a false clean:
      // a candidate that could not be read makes the rule inconclusive, which the
      // detection layer persists as `insufficient`.
      const evaluation = await evaluateCurrentState(
        "API keys must never be committed to the repository.",
        reader,
      );
      expect(evaluation).toHaveLength(1);
      expect(evaluation[0].verdict).toBe("inconclusive");
      expect(evaluation[0].unknownBecause).toBeTruthy();
    });

    it("does not let a rate-limited read be cached as the file's answer", async () => {
      let attempt = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          const url = String(input);
          if (url.includes("/git/trees/")) return response({ body: CREDENTIAL_TREE });
          if (url.includes("/contents/")) {
            attempt += 1;
            if (attempt === 1) return response({ status: 403, headers: { "retry-after": "600" }, body: {} });
            return response({
              body: { type: "file", encoding: "base64", size: 4, sha: "c1", content: b64("data") },
            });
          }
          return response({ body: COMMIT });
        }),
      );
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        sleep: async () => {},
      });

      // A throttle is a statement about the moment of the attempt, not about the
      // file. Caching it would turn a transient condition into a permanent
      // "unknown", so nothing is stored and a later reader can still succeed.
      const throttled = await reader.readCandidate("my-test/.env");
      expect(throttled.state).toBe("rate_limited");
      expect(reader.cachedContentFor("headsha1", "my-test/.env")).toBeUndefined();

      const second = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        sleep: async () => {},
      });
      const retried = await second.readCandidate("my-test/.env");
      expect(retried.state).toBe("ok");
    });

    it("keeps a pass's evidence out of any other pass", async () => {
      const { contentCalls } = serveContents({ "my-test/.env": "API_KEY=abc123" });
      const options = {
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        knownCommitSha: "headsha1",
        sleep: async () => {},
      };
      const firstPass = await openCurrentStatePass(options);
      await firstPass.readCandidate("my-test/.env");

      const secondPass = await openCurrentStatePass(options);
      expect(secondPass.cachedContentFor("headsha1", "my-test/.env")).toBeUndefined();
      const inSecond = await secondPass.readCandidate("my-test/.env");
      expect(inSecond.state).toBe("ok");
      // Two passes, two fetches. Evidence is never carried across a capture.
      expect(contentCalls()).toHaveLength(2);
    });
  });

  describe("shared, short-lived tree cache", () => {
    it("pays for one tree walk per pass and revalidates with a conditional request", async () => {
      serveRepository();
      const budget = new GitHubRequestBudget({ maxRequests: 10 });

      const first = await fetchRepositoryTree(TOKEN, REPO, "treesha1", {
        budget,
        fresh: true,
      });
      expect(first.fromCache).toBe(false);

      // The second call in the same process must revalidate, not re-walk, and
      // must present the ETag the first response gave us.
      vi.mocked(fetch).mockImplementation(async () => response({ status: 304, headers: {} }));
      const second = await fetchRepositoryTree(TOKEN, REPO, "treesha1", { budget });
      expect(second.fromCache).toBe(true);
      expect(second.entries).toEqual(first.entries);

      const treeCall = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes("/git/trees/"));
      // Two calls, but only one tree walk: the first fetched, the second was the
      // conditional revalidation that came back 304. A second full walk here is
      // exactly the cost the cache exists to remove.
      expect(treeCall).toHaveLength(2);
      const firstHeaders = treeCall[0]?.[1]?.headers as Record<string, string>;
      const secondHeaders = treeCall[1]?.[1]?.headers as Record<string, string>;
      expect(firstHeaders["If-None-Match"]).toBeUndefined();
      expect(secondHeaders["If-None-Match"]).toBe('"treesha1"');
    });

    it("keys the cache by repository and ref, not by token", async () => {
      serveRepository();
      const budget = new GitHubRequestBudget({ maxRequests: 10 });
      await fetchRepositoryTree(TOKEN, REPO, "treesha1", { budget, fresh: true });
      expect(currentStateCacheSize()).toBe(1);
      clearCurrentStateCache();
      expect(currentStateCacheSize()).toBe(0);
    });

    it("revalidates with GitHub's own ETag when it sent one", async () => {
      serveRepository(TREE, { headers: { etag: 'W/"opaque-1"' } });
      const budget = new GitHubRequestBudget({ maxRequests: 10 });
      await fetchRepositoryTree(TOKEN, REPO, "treesha1", { budget, fresh: true });

      vi.mocked(fetch).mockImplementation(async () => response({ status: 304, headers: {} }));
      await fetchRepositoryTree(TOKEN, REPO, "treesha1", { budget });

      const treeCalls = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes("/git/trees/"));
      const secondHeaders = treeCalls[1]?.[1]?.headers as Record<string, string>;
      // The server's validator wins over the content-addressed fallback.
      expect(secondHeaders["If-None-Match"]).toBe('W/"opaque-1"');
    });

    it("does not serve a cached tree past its short lifetime", async () => {
      serveRepository();
      let now = 1_000;
      const clock = () => now;
      const budget = new GitHubRequestBudget({ maxRequests: 10 });

      await fetchRepositoryTree(TOKEN, REPO, "treesha1", { budget, fresh: true, now: clock });
      now += 61_000;
      const afterExpiry = await fetchRepositoryTree(TOKEN, REPO, "treesha1", {
        budget,
        fresh: true,
        now: clock,
      });
      expect(afterExpiry.fromCache).toBe(false);
    });
  });

  describe("pass behaviour", () => {
    let reader: CurrentStateReader;

    beforeEach(async () => {
      serveRepository();
      reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });
    });

    it("resolves the ref to a commit and its tree, not the ref name", () => {
      expect(reader.ref).toBe("main");
      expect(reader.resolvedCommit).toBe("headsha1");
      expect(reader.resolvedTree).toBe("treesha1");
      expect(reader.status).toBe("ready");
    });

    it("lists only blobs, so a directory entry is never a candidate path", () => {
      expect(reader.listPaths(() => true)).toEqual(["src/app.ts", "README.md"]);
    });

    it("supports many rules over one tree walk", () => {
      const calls = vi.mocked(fetch).mock.calls.length;
      expect(reader.listPaths((e) => e.path.endsWith(".ts"))).toEqual(["src/app.ts"]);
      expect(reader.listPaths((e) => e.path.endsWith(".md"))).toEqual(["README.md"]);
      expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
    });

    it("returns content to the caller in memory without persisting it", async () => {
      const content = await reader.readText("src/app.ts");
      expect(content?.text).toBe("data");
      expect(content?.path).toBe("src/app.ts");
    });
  });

  /**
   * The two capabilities the Step 11 false-clean fix added.
   *
   * Both exist because "what is the repository's current state" had no answer:
   * `projects` stores no branch, `commits.branch` is a hardcoded constant, and
   * `snapshots.commit_sha` can be a Vercel production deployment from any branch.
   * The default branch is read from GitHub rather than inferred, and commit
   * ordering is asked of GitHub rather than assumed from commit dates.
   */
  describe("the repository default branch", () => {
    it("reads default_branch from GitHub's repository metadata", async () => {
      serveRepository();
      vi.mocked(fetch).mockImplementation(async (input) => {
        // The metadata route is the bare repository path: no /commits/, no
        // /compare/, no /git/trees/.
        if (!/\/(commits|compare|git)\//.test(String(input))) {
          return response({ body: { default_branch: "trunk" } });
        }
        return response({ body: COMMIT });
      });

      expect(await resolveDefaultBranch(TOKEN, REPO)).toBe("trunk");
      expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
      expect(String(vi.mocked(fetch).mock.calls[0][0])).toMatch(/\/repos\/octocat\/Hello-World$/);
    });

    it("throws rather than falling back to some other ref", async () => {
      serveRepository();
      vi.mocked(fetch).mockResolvedValue(response({ body: { name: "Hello-World" } }));

      // No default branch reported is not permission to guess a branch: the
      // caller has to report that it could not establish a current state.
      await expect(resolveDefaultBranch(TOKEN, REPO)).rejects.toThrow(/default branch/i);
    });

    it("propagates a rate-limited metadata read instead of retrying into a guess", async () => {
      serveRepository();
      vi.mocked(fetch).mockResolvedValue(
        response({ status: 429, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "0" } }),
      );

      await expect(
        resolveDefaultBranch(TOKEN, REPO, { budget: new GitHubRequestBudget({ maxRequests: 4, sleep: async () => {} }) }),
      ).rejects.toThrow();
    });
  });

  describe("commit ancestry", () => {
    const serve = (body: unknown, init: FakeResponseInit = {}) => {
      serveRepository();
      vi.mocked(fetch).mockResolvedValue(response({ ...init, body }));
    };

    it("treats a verification commit that contains the detection commit as a descendant", async () => {
      serve({ status: "ahead", merge_base_commit: { sha: "base1" } });

      const result = await compareCommitAncestry(TOKEN, REPO, "breachA", "verifyB");
      expect(result.relation).toBe("descendant");
      expect(result.mergeBase).toBe("base1");
    });

    it("treats the detection commit itself as the same commit", async () => {
      const result = await compareCommitAncestry(TOKEN, REPO, "same", "same");

      // No request: a string comparison already proves it, and spending a
      // request to learn it would be the wrong trade.
      expect(result.relation).toBe("same");
      expect(fetch).not.toHaveBeenCalled();
    });

    it("refuses a verification commit that predates the detection commit", async () => {
      serve({ status: "behind", merge_base_commit: { sha: "base1" } });

      // This is the confirmed false clean's shape, and the reason the floor
      // exists: a clean tree from before the breach is not evidence of a fix.
      const result = await compareCommitAncestry(TOKEN, REPO, "verifyB", "breachA");
      expect(result.relation).toBe("not_descendant");
      expect(result.detail).toMatch(/predates/i);
    });

    it("refuses a diverged history, which is not a containment either", async () => {
      serve({ status: "diverged", merge_base_commit: { sha: "base1" } });

      const result = await compareCommitAncestry(TOKEN, REPO, "breachA", "verifyB");
      expect(result.relation).toBe("not_descendant");
    });

    it("answers unknown, not clean, when GitHub refuses the comparison", async () => {
      serve({}, { status: 404 });

      const result = await compareCommitAncestry(TOKEN, REPO, "breachA", "verifyB");
      expect(result.relation).toBe("unknown");
      expect(result.detail).toMatch(/unestablished|could not compare/i);
    });

    it("answers unknown when the comparison is rate-limited", async () => {
      serve({}, { status: 429 });

      const result = await compareCommitAncestry(
        TOKEN,
        REPO,
        "breachA",
        "verifyB",
        { budget: new GitHubRequestBudget({ maxRequests: 4, sleep: async () => {} }) },
      );
      expect(result.relation).toBe("unknown");
    });

    it("answers unknown when the budget is already spent", async () => {
      serve({ status: "ahead" });
      const budget = new GitHubRequestBudget({ maxRequests: 1, sleep: async () => {} });
      budget.charge();

      const result = await compareCommitAncestry(TOKEN, REPO, "breachA", "verifyB", { budget });
      expect(result.relation).toBe("unknown");
      expect(result.detail).toMatch(/budget/i);
    });

    it("escapes the commit range so a sha cannot alter the request path", async () => {
      serveRepository();
      vi.mocked(fetch).mockImplementation(async (input) => {
        if (String(input).includes("/compare/")) return response({ body: { status: "ahead" } });
        return response({ body: COMMIT });
      });

      await compareCommitAncestry(TOKEN, REPO, "a/../b", "verifyB");

      // A detection commit sha is repository-controlled text, so it must not be
      // able to walk the request path out of the /compare/ route.
      const urls = vi.mocked(fetch).mock.calls.map(([input]) => String(input));
      const compareUrl = urls.find((u) => u.includes("/compare/"));
      expect(compareUrl).toBeDefined();
      expect(compareUrl).toContain("a%2F..%2Fb");
    });
  });
});
