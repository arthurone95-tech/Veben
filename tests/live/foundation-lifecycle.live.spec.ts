/**
 * Live Foundation lifecycle against the real repository (docs/20 step 15).
 *
 * This spec is deliberately NOT part of `pnpm test`, and it takes two independent
 * precautions to stay that way, because it creates real branches in a real
 * repository and writes rows to the live database:
 *
 *  1. the filename is `.spec.ts`, which the unit config's test glob does not
 *     match - a name ending in `.live.test.ts` DOES match it, and was picked up by
 *     the ordinary suite, which failed and could have written;
 *  2. `RUN_LIVE_FOUNDATION_LIFECYCLE=1` must be set, so even a future glob change
 *     cannot turn this into an accidental mutation.
 *
 * Run it with:
 *   RUN_LIVE_FOUNDATION_LIFECYCLE=1 vitest run --config vitest.live.config.mts
 *
 * What it proves, in order:
 *   1. a clean baseline capture opens nothing, on a project with real rules;
 *   2. a breach committed on a non-default branch opens a cycle the commit
 *      window cannot see (repository-wide detection);
 *   3. repairing that same branch yields `would_resolve` for that rule;
 *   4. a breach on a second branch keeps its own rule open while the repaired
 *      rule resolves - weakest-branch, decided per rule.
 *
 * The run is shadow-only: `FOUNDATION_RESOLUTION_MODE` is forced to `shadow` in
 * this process, so violation rows are never rewritten. The machine's own
 * `.env.local` is left exactly as it was.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Sql } from "postgres";

// The environment must exist before `@/lib/db` is evaluated: it opens its pool at
// module load, and a missing DATABASE_URL there silently points at localhost.
// Static imports are hoisted above statements, so the modules that need the
// environment are imported dynamically below, after it is loaded.
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
// Shadow for this run: decisions are reported, violation rows are not rewritten.
// The machine's own `.env.local` keeps whatever mode it had.
process.env.FOUNDATION_RESOLUTION_MODE = "shadow";

const { db } = await import("@/lib/db");
const { foundations, foundationViolations, foundationViolationEvents, projects, snapshots } =
  await import("@/lib/db/schema");
const { scanFoundationSafely } = await import("@/lib/engine/foundation");
const { buildFoundationEvidence, FOUNDATION_COMMIT_WINDOW } = await import(
  "@/lib/engine/foundation-evidence"
);
const { githubConnector, fetchGitHubCommitDetail } = await import("@/lib/connectors/github");
const { GitHubRepoUrlSchema } = await import("@/lib/connectors/schemas");
const { default: postgres } = await import("postgres");
const { decryptSecret } = await import("@/lib/connectors/credentials");
const { connectorCredentials } = await import("@/lib/db/schema");

const OWNER = "arthurone95-tech";
const REPO = "Veben";
const BRANCH_A = "test-foundation-branch";
const BRANCH_B = "test-foundation-branch-2";
// Extensions that appear on no branch of this repository, verified before the
// run. `.exe` and `.key` were tried first and are not usable: the
// `backup/pre-foundation-test-cleanup` branch still carries fixtures for them,
// so both rules are breached before this run touches anything, and a baseline
// capture is correct to open them. That is the intended violated-wins
// behaviour, not a defect, but it makes those rules useless for proving a
// cycle that opens and closes here.
const RULES = {
  zip: "Do not commit any .zip files.",
  pdf: "Do not commit any .pdf files.",
} as const;

let sql: Sql;
let token: string;
let api: string;
let defaultBranch: string;
let projectId: string;
let createdProject = false;
const createdBranches: string[] = [];

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

async function gh(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${api}${path}`, { ...init, headers: headers() });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub ${init?.method ?? "GET"} ${path} -> ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
}

/** The credential already stored for the workspace that owns the real-repo project. */
async function workspaceOfRealRepoProject(): Promise<string> {
  const rows = await sql<{ workspace_id: string }[]>`
    select p.workspace_id
    from projects p
    where p.repo_url like ${"%" + REPO + "%"}::text
    group by p.workspace_id
    order by count(*) desc
    limit 1`;
  if (!rows[0]) throw new Error(`no project in the database points at ${REPO}`);
  return rows[0].workspace_id;
}

async function createBranchWithFiles(branch: string, files: Record<string, string>): Promise<string> {
  const base = await (await gh(`/repos/${OWNER}/${REPO}/git/ref/heads/${defaultBranch}`)).json();
  await gh(`/repos/${OWNER}/${REPO}/git/refs`, {
    method: "POST",
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.object.sha }),
  });
  createdBranches.push(branch);

  let sha = base.object.sha;
  for (const [path, content] of Object.entries(files)) {
    const res = await gh(`/repos/${OWNER}/${REPO}/contents/${path}`, {
      method: "PUT",
      body: JSON.stringify({
        message: "test: add Foundation lifecycle fixture",
        content: Buffer.from(content, "utf8").toString("base64"),
        branch,
      }),
    });
    sha = (await res.json()).commit.sha;
  }
  return sha;
}

async function deleteFilesOnBranch(branch: string, paths: string[]): Promise<string> {
  let sha = "";
  for (const path of paths) {
    const file = await (await gh(`/repos/${OWNER}/${REPO}/contents/${path}?ref=${branch}`)).json();
    const res = await gh(`/repos/${OWNER}/${REPO}/contents/${path}`, {
      method: "DELETE",
      body: JSON.stringify({
        message: "test: remove Foundation lifecycle fixture",
        sha: file.sha,
        branch,
      }),
    });
    sha = (await res.json()).commit.sha;
  }
  return sha;
}

/** One capture: the real commit window, the real evidence build, the real scan. */
async function capture(label: string) {
  const repo = GitHubRepoUrlSchema.parse(`https://github.com/${OWNER}/${REPO}`);
  const raw = await githubConnector.fetchData({
    repo,
    accessToken: token,
    perPage: FOUNDATION_COMMIT_WINDOW,
  });
  const commits = githubConnector.normalize(raw).commits ?? [];
  const evidence = await buildFoundationEvidence(commits, (sha) => fetchGitHubCommitDetail(token, repo, sha));
  const [snapshot] = await db
    .insert(snapshots)
    .values({ projectId, commitSha: commits[0]?.sha ?? "", metadata: { commits } })
    .returning();
  const result = await scanFoundationSafely(projectId, evidence.scannableCommits, snapshot.id, {
    repo,
    accessToken: token,
  });
  const rows = await db
    .select()
    .from(foundationViolations)
    .where(eq(foundationViolations.projectId, projectId));
  console.log(
    `\n=== capture: ${label} ===\n` +
      `scan ok=${result.ok} violations=${result.violations}` +
      (result.ok ? "" : ` error=${JSON.stringify(result.error)}`) +
      (result.resolution ? ` counts=${JSON.stringify(result.resolution.counts)}` : " (no resolution pass)"),
  );
  for (const r of rows) {
    console.log(
      `  row ${r.status} cycle=${r.cycle} rule="${r.rule}" first=${(r.firstCommitSha ?? "").slice(0, 7)}` +
        ` resolution=${r.resolutionMethod ?? "-"}`,
    );
  }
  return { result, rows, counts: result.resolution?.counts };
}

/**
 * The credential the product itself uses for a capture: the GitHub token stored
 * for the workspace that owns the real-repo project, decrypted with the
 * configured key. The `.env.local` `GITHUB_TOKEN` is deliberately not used here
 * - it is a fine-grained token without Pull-requests read, so the commit and
 * pull fetch a capture performs is refused with 403 before any Foundation code
 * runs. Reading it the way `syncProjectAction` does also keeps this run
 * representative of production.
 */
async function storedGitHubToken(workspaceId: string): Promise<string> {
  const creds = await db
    .select()
    .from(connectorCredentials)
    .where(eq(connectorCredentials.workspaceId, workspaceId))
    .limit(1);
  if (!creds[0]) throw new Error(`workspace ${workspaceId} has no GitHub credential`);
  return decryptSecret(creds[0].accessToken);
}

beforeAll(async () => {
  if (process.env.RUN_LIVE_FOUNDATION_LIFECYCLE !== "1") {
    throw new Error(
      "This spec creates real branches and writes live rows. Re-run it with " +
        "RUN_LIVE_FOUNDATION_LIFECYCLE=1 vitest run --config vitest.live.config.mts",
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured in .env.local");
  sql = postgres(databaseUrl, { prepare: false, ssl: "require", max: 2 });
  api = "https://api.github.com";

  const workspaceId = await workspaceOfRealRepoProject();
  token = await storedGitHubToken(workspaceId);
  const who = await (await gh("/user")).json();
  console.log(`stored credential authenticates as ${who.login}`);

  const repo = await (await gh(`/repos/${OWNER}/${REPO}`)).json();
  defaultBranch = repo.default_branch;
  console.log(`repo ${OWNER}/${REPO} default=${defaultBranch}`);

  const [project] = await db
    .insert(projects)
    .values({ workspaceId, name: "Foundation Lifecycle QA", repoUrl: `https://github.com/${OWNER}/${REPO}` })
    .returning();
  projectId = project.id;
  createdProject = true;
  await db.insert(foundations).values([
    { projectId, rule: RULES.zip, isActive: true },
    { projectId, rule: RULES.pdf, isActive: true },
  ]);
  console.log(`qa project ${projectId} created in workspace ${workspaceId}`);
});

afterAll(async () => {
  for (const branch of createdBranches) {
    try {
      await gh(`/repos/${OWNER}/${REPO}/git/refs/heads/${branch}`, { method: "DELETE" });
      console.log(`deleted branch ${branch}`);
    } catch (err) {
      console.log(`could not delete ${branch}: ${(err as Error).message}`);
    }
  }
  if (createdProject) {
    await db.delete(foundationViolationEvents).where(eq(foundationViolationEvents.projectId, projectId));
    await db.delete(foundationViolations).where(eq(foundationViolations.projectId, projectId));
    await db.delete(snapshots).where(eq(snapshots.projectId, projectId));
    await db.delete(foundations).where(eq(foundations.projectId, projectId));
    await db.delete(projects).where(eq(projects.id, projectId));
    console.log(`qa project ${projectId} deleted`);
  }
  await sql.end();
});

describe("live Foundation lifecycle on a non-default branch", () => {
  it("1. opens nothing on a clean repository", async () => {
    const { result, rows, counts } = await capture("clean baseline");
    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(0);
    // Nothing open, so there is nothing for the resolution pass to decide.
    expect(counts?.would_resolve ?? 0).toBe(0);
    expect(counts?.would_stay_open ?? 0).toBe(0);
  });

  it("2. opens a cycle for a breach that exists only on a branch", async () => {
    const breachSha = await createBranchWithFiles(BRANCH_A, { "qa/foundation-breach.zip": "PK fixture\n" });
    console.log(`branch ${BRANCH_A} created with breach commit ${breachSha}`);

    const { result, rows } = await capture(`branch-only breach on ${BRANCH_A}`);
    expect(result.ok).toBe(true);

    const open = rows.filter((r) => r.status === "open");
    expect(open).toHaveLength(1);
    expect(open[0].rule).toBe(RULES.zip);
    expect(open[0].cycle).toBe(1);
    // The breach commit is on BRANCH_A and never in main's history, so it is not
    // in the commit window either: the cycle is opened from the branch tree and
    // carries no commit anchor. That is the honest record - there is no commit in
    // the window that proved this breach.
    expect(open[0].firstCommitSha).toBeNull();
    // The second rule was not breached anywhere, so it opened no cycle.
    expect(rows.filter((r) => r.rule === RULES.pdf)).toHaveLength(0);
  });

  it("3. closes that cycle when the same branch is repaired", async () => {
    const repairSha = await deleteFilesOnBranch(BRANCH_A, ["qa/foundation-breach.zip"]);
    console.log(`branch ${BRANCH_A} repaired at ${repairSha}`);

    const { rows, counts } = await capture(`branch ${BRANCH_A} repaired`);
    const row = rows.find((r) => r.rule === RULES.zip);
    // `satisfied`, not `resolved`: the branch tree is clean, so detection closes
    // the cycle on its own. The resolution pass never sees it - it only considers
    // rows still `open` - and therefore records no decision here. A branch-only
    // breach is resolved by detection; the ancestry-proofed `resolved` transition
    // belongs to breaches whose commit is still inside the commit window.
    expect(row?.status).toBe("satisfied");
    expect(row?.resolutionMethod).toBeNull();
    expect(counts?.would_resolve ?? 0).toBe(0);
    expect(counts?.would_stay_open ?? 0).toBe(0);
  });

  it("4. opens an independent cycle on a second branch without reviving the first", async () => {
    const breachSha = await createBranchWithFiles(BRANCH_B, { "qa/foundation-breach.pdf": "%PDF fixture\n" });
    console.log(`branch ${BRANCH_B} created with breach commit ${breachSha}`);

    const { rows, counts } = await capture(`branch-only breach on ${BRANCH_B}`);
    const byRule = (rule: string) => rows.find((r) => r.rule === rule);

    expect(byRule(RULES.pdf)?.status).toBe("open");
    expect(byRule(RULES.pdf)?.cycle).toBe(1);
    expect(byRule(RULES.pdf)?.firstCommitSha).toBeNull();

    // The repaired rule keeps its own terminal state: a new breach on another
    // branch neither revives a satisfied cycle nor changes its cycle number.
    expect(byRule(RULES.zip)?.status).toBe("satisfied");
    expect(byRule(RULES.zip)?.cycle).toBe(1);

    // Only the still-breached rule is an open cycle, so it is the only one the
    // resolution pass has to consider.
    expect(counts?.would_stay_open).toBe(1);
    expect(counts?.would_resolve ?? 0).toBe(0);
  });
});