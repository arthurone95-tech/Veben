/**
 * E2E provider mock server (docs/13 §14, M6).
 *
 * A local HTTP server on 127.0.0.1:9411 that simulates the external providers
 * Veben talks to (GitHub API, Vercel API, Sentry API, NVIDIA revisions). It is
 * pointed at by the base-URL env overrides added to the connectors:
 *
 *   GITHUB_API_BASE=http://127.0.0.1:9411/github
 *   GITHUB_LOGIN_BASE=http://127.0.0.1:9411/github-login
 *   VERCEL_API_BASE=http://127.0.0.1:9411/vercel
 *   SENTRY_API_BASE=http://127.0.0.1:9411/sentry/api/0
 *   NVIDIA_REVISION_BASE_URL=http://127.0.0.1:9411/nvidia/v1
 *
 * The server branches purely on the Authorization bearer token, so seeded
 * connector credentials in each workspace decide what each workspace sees:
 *
 *   mock-github-veben      -> GitHub always OK
 *   mock-vercel-veben      -> main workspace deployments (asbuilt HEAD)
 *   mock-vercel-partial    -> partial-workspace deployments (partial HEAD)
 *   mock-sentry-veben      -> Sentry OK for org "e2e-org"
 *   mock-sentry-bad        -> 401 on every Sentry route
 *   org "e2e-bad"          -> 401 on /projects/{org}/{project}/issues/
 *
 * It is used only by the E2E suite and must never be reachable from a
 * production app or a real provider account. Plain ESM (not type-checked).
 */

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEED = JSON.parse(readFileSync(join(__dirname, "seed-data.json"), "utf8"));

export const MOCK_PORT = Number(process.env.E2E_MOCK_PORT ?? 9411);

export const GITHUB_TOKENS = new Set([SEED.tokens.github]);
export const VERCEL_TOKENS = new Set([SEED.tokens.vercelMain, SEED.tokens.vercelPartial]);
export const SENTRY_TOKENS = new Set([SEED.tokens.sentryGood, SEED.tokens.sentryBad]);

const COMMITS_BY_REPO = Object.fromEntries(
  Object.entries(SEED.commits).map(([key, commits]) => {
    const projectKey = key === "sync" ? "pending" : key;
    const project = SEED.projects.find((p) => p.key === projectKey);
    const repo = (project?.repoUrl ?? "")
      .replace(/^https:\/\/github\.com\//, "")
      .replace(/\.git$/, "")
      .replace(/\/+$/, "");
    return [repo, commits];
  }),
);

function githubCommitJson(c) {
  return {
    sha: c.sha,
    html_url: `https://github.com/e2e-org/pending-repo/commit/${c.sha}`,
    commit: { message: c.message, author: { name: c.author, date: c.date } },
    author: { login: c.author },
    parents: [],
  };
}

function sendJson(res, status, body) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(payload);
}

function token(req) {
  const auth = req.headers.authorization ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : "";
}

function route(req, res) {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const p = url.pathname;
  const tok = token(req);

  if (p === "/health") return sendJson(res, 204);

  // ---------------- GitHub (prefix /github) ----------------
  if (p === "/github/user") {
    if (!GITHUB_TOKENS.has(tok)) return sendJson(res, 401, { message: "Bad credentials" });
    return sendJson(res, 200, { login: "e2e-agent", id: 1000, avatar_url: null });
  }
  const ghMatch = /^\/github\/repos\/([^/]+)\/([^/]+)\/commits(?:\/([a-f0-9]+))?$/.exec(p);
  if (ghMatch) {
    if (!GITHUB_TOKENS.has(tok)) return sendJson(res, 401, { message: "Bad credentials" });
    const [, owner, repo, sha] = ghMatch;
    if (owner !== "e2e-org") return sendJson(res, 404, { message: "Not Found" });
    const commits = COMMITS_BY_REPO[`${owner}/${repo}`] ?? [];
    if (sha) {
      const found = commits.find((c) => c.sha === sha);
      if (!found) return sendJson(res, 404, { message: "Not Found" });
      return sendJson(res, 200, {
        sha: found.sha,
        html_url: `https://github.com/${owner}/${repo}/commit/${found.sha}`,
        commit: { message: found.message, author: { name: found.author, date: found.date } },
        author: { login: found.author },
        files: (found.files ?? []).map((filename) => ({
          filename,
          status: "modified",
          additions: 1,
          deletions: 0,
          patch: null,
        })),
      });
    }
    return sendJson(res, 200, commits.map((c) => githubCommitJson(c)));
  }
  const ghPulls = /^\/github\/repos\/([^/]+)\/([^/]+)\/pulls$/.exec(p);
  if (ghPulls) {
    if (!GITHUB_TOKENS.has(tok)) return sendJson(res, 401, { message: "Bad credentials" });
    return sendJson(res, 200, []);
  }
  if (p.startsWith("/github/")) return sendJson(res, 404, { message: "Not Found" });

  // ---------------- GitHub OAuth (prefix /github-login) ----------------
  if (p === "/github-login/authorize" || p === "/github-login/access_token") {
    return sendJson(res, 501, { error: "OAuth not exercised by E2E (tokens are seeded)." });
  }

  // ---------------- Vercel (prefix /vercel) ----------------
  if (p === "/vercel/v2/user") {
    if (!VERCEL_TOKENS.has(tok)) return sendJson(res, 401, { error: "Invalid token" });
    return sendJson(res, 200, { user: { username: "e2e-veben", name: "E2E Veben" } });
  }
  if (p === "/vercel/v2/teams") {
    if (!VERCEL_TOKENS.has(tok)) return sendJson(res, 401, { error: "Invalid token" });
    return sendJson(res, 200, { teams: [{ id: "e2e-team", slug: "e2e-team", name: "E2E Team" }] });
  }
  if (p === "/vercel/v9/projects") {
    if (!VERCEL_TOKENS.has(tok)) return sendJson(res, 401, { error: "Invalid token" });
    return sendJson(res, 200, {
      projects: [
        { id: SEED.vercelProjectIds.main, name: "veben-e2e" },
        { id: SEED.vercelProjectIds.partial, name: "veben-e2e-partial" },
      ],
    });
  }
  if (p === "/vercel/v6/deployments") {
    if (!VERCEL_TOKENS.has(tok)) return sendJson(res, 401, { error: "Invalid token" });
    const dep =
      tok === SEED.tokens.vercelMain
        ? SEED.deployments[SEED.vercelProjectIds.main]
        : SEED.deployments[SEED.vercelProjectIds.partial];
    return sendJson(res, 200, {
      deployments: [
        {
          uid: dep.deploymentId,
          id: dep.deploymentId,
          readyState: "READY",
          state: "READY",
          target: "production",
          url: dep.url,
          created: Date.now() - 86400000,
          meta: { githubCommitSha: dep.sha },
        },
      ],
    });
  }
  if (p.startsWith("/vercel/")) return sendJson(res, 404, { error: "Not found" });

  // ---------------- Sentry (prefix /sentry/api/0) ----------------
  if (p === "/sentry/api/0/organizations/") {
    if (tok !== SEED.tokens.sentryGood) return sendJson(res, 401, { detail: "Invalid token" });
    return sendJson(res, 200, [{ slug: SEED.sentryOrg, name: "E2E Org", id: "1" }]);
  }
  const sentryOrgsProjects = p.match(/^\/sentry\/api\/0\/organizations\/([^/]+)\/projects\/$/);
  if (sentryOrgsProjects) {
    if (tok !== SEED.tokens.sentryGood) return sendJson(res, 401, { detail: "Invalid token" });
    const [, org] = sentryOrgsProjects;
    if (org === SEED.sentryBadOrg) return sendJson(res, 401, { detail: "You may not access this org" });
    return sendJson(res, 200, [{ slug: SEED.sentryProject, name: "E2E Sentry Project", id: "101" }]);
  }
  const sentryIssues = p.match(/^\/sentry\/api\/0\/projects\/([^/]+)\/([^/]+)\/issues\/$/);
  if (sentryIssues) {
    if (!SENTRY_TOKENS.has(tok)) return sendJson(res, 401, { detail: "Invalid token" });
    const [, org] = sentryIssues;
    if (org === SEED.sentryBadOrg || tok === SEED.tokens.sentryBad)
      return sendJson(res, 401, { detail: "You do not have permission to access this project" });
    return sendJson(res, 200, SEED.sentryIssues.map(issueToSentryJson));
  }
  const sentryRelease = p.match(/^\/sentry\/api\/0\/issues\/(\d+)\/releases\/latest\/$/);
  if (sentryRelease) {
    if (!SENTRY_TOKENS.has(tok)) return sendJson(res, 401, { detail: "Invalid token" });
    return sendJson(res, 200, [{ version: SEED.sentryIssues[0]?.releaseSha ?? "development" }]);
  }
  if (p.startsWith("/sentry/")) return sendJson(res, 404, { detail: "Not found" });

  // ---------------- NVIDIA revisions (prefix /nvidia/v1) ----------------
  if (p === `/nvidia/v1${SEED.nvidia.path}`) {
    if (tok !== SEED.nvidia.apiKey) return sendJson(res, 401, { error: "Invalid API key" });
    return sendJson(res, 200, {
      id: "chatcmpl-e2e",
      choices: [
        {
          message: {
            role: "assistant",
            content: JSON.stringify({
              content: SEED.revisionSuggestion.content,
              reason: SEED.revisionSuggestion.reason,
            }),
          },
        },
      ],
    });
  }

  return sendJson(res, 404, { detail: "Unmatched mock route" });
}

function issueToSentryJson(issue) {
  return {
    id: issue.id,
    title: issue.title,
    level: issue.level,
    count: issue.count,
    status: "unresolved",
    permalink: issue.permalink,
    firstSeen: "2026-08-11T14:00:00Z",
    lastSeen: "2026-08-12T10:00:00Z",
  };
}

export function createMockHandler() {
  return route;
}

export function startMockServer(port = MOCK_PORT) {
  const server = createServer((req, res) => {
    try {
      route(req, res);
    } catch (err) {
      sendJson(res, 500, { detail: String(err?.message ?? err) });
    }
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const portArg = process.argv.indexOf("--port");
  const port = portArg !== -1 ? Number(process.argv[portArg + 1]) : MOCK_PORT;
  startMockServer(port).then((server) => {
    const addr = server.address();
    console.log(`[mock] E2E provider mock listening on http://127.0.0.1:${addr.port}`);
  });
}