/**
 * E2E reset + deterministic seed (docs/13 §14, M6).
 *
 * Truncates every app table and rebuilds the fixed E2E data set described in
 * docs/16 §13. It is destructive by design — it must ONLY ever point at the
 * dedicated E2E Supabase project (the one whose credentials live in .env.e2e).
 *
 * Required env (from .env.e2e):
 *   E2E_SUPABASE_URL, E2E_SUPABASE_ANON_KEY, E2E_SUPABASE_SERVICE_ROLE_KEY,
 *   E2E_DATABASE_URL, E2E_CREDENTIALS_ENCRYPTION_KEY
 *
 * Usage: node scripts/e2e-reset.mjs [--yes]
 * The --yes flag (or CI=1) is required because this wipes app tables.
 *
 * Plain ESM (not type-checked directly; it stays out of tsconfig). The seed
 * constants live in tests/e2e/support/seed-data.json so the mock provider and
 * the Playwright specs observe the exact same data.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SEED = JSON.parse(readFileSync(join(__dirname, "..", "tests", "e2e", "support", "seed-data.json"), "utf8"));

function loadEnvFile(filePath = ".env.e2e") {
  const abs = resolve(process.cwd(), filePath);
  let text;
  try {
    text = readFileSync(abs, "utf8");
  } catch {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.startsWith("\"") && value.endsWith("\"")) value = value.slice(1, -1);
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

const APP_TABLES = [
  "foundation_violations",
  "inspections",
  "deviations",
  "revisions",
  "connector_credentials",
  "commits",
  "deployments",
  "error_groups",
  "webhook_events",
  "foundations",
  "blueprints",
  "snapshots",
  "projects",
  "workspaces",
];

// Mirror of lib/connectors/credentials.ts so seeded tokens decrypt with the
// app's CREDENTIALS_ENCRYPTION_KEY. AES-256-GCM, PBKDF2 100k, salt
// "veben-credentials-v1", base64(iv):base64(ciphertext+tag).
async function encryptSecret(plaintext, keySecret) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(keySecret.trim()),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode("veben-credentials-v1"), iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return `${Buffer.from(iv).toString("base64")}:${Buffer.from(new Uint8Array(ciphertext)).toString("base64")}`;
}

function nominalCommit(c) {
  return {
    id: c.sha,
    sha: c.sha,
    message: c.message,
    author: c.author,
    timestamp: c.date,
    repo: "",
    branch: "main",
    changed_files: c.files ?? [],
    raw_url: `https://github.com/e2e-org/pending-repo/commit/${c.sha}`,
  };
}

/**
 * Applies every migration in `drizzle/meta/_journal.json` that the target
 * database has not recorded yet, using drizzle's own migrator so the journal
 * stays the single source of truth. Uses the migrator directly rather than
 * spawning `drizzle-kit` so it stays a library call (no shell, no PATH games)
 * and fails loudly on a bad migration.
 */
async function applyMigrations(client) {
  const journalPath = join(__dirname, "..", "drizzle", "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  const applied = new Set();

  let recorded;
  try {
    recorded = await client`select created_at from drizzle.__drizzle_migrations`;
    for (const row of recorded) applied.add(Number(row.created_at));
  } catch {
    // No bookkeeping table yet: this is a brand-new database, so every
    // migration is pending.
  }

  const pending = journal.entries.filter((e) => !applied.has(Number(e.when)));
  if (pending.length === 0) {
    console.log(`[reset] Schema already current (${journal.entries.length} migrations)`);
    return;
  }

  const pendingTags = pending.map((e) => e.tag);
  console.log(`[reset] Applying ${pending.length} migration(s): ${pendingTags.join(", ")}`);
  await migrate(drizzle(client), { migrationsFolder: join(__dirname, "..", "drizzle") });
  console.log(`[reset] Migrations applied: ${pendingTags.join(", ")}`);
}

async function main() {
  const requireYes = process.env.CI !== "1" && !process.argv.includes("--yes");
  if (requireYes) {
    console.error(
      "[reset] Refusing to run without --yes. This script TRUNCATES every app table.\n" +
        "        Run `node scripts/e2e-reset.mjs --yes` against your DEDICATED E2E database only.",
    );
    process.exit(1);
  }

  loadEnvFile();
  const REQUIRE = [
    "E2E_SUPABASE_URL",
    "E2E_SUPABASE_ANON_KEY",
    "E2E_SUPABASE_SERVICE_ROLE_KEY",
    "E2E_DATABASE_URL",
    "E2E_CREDENTIALS_ENCRYPTION_KEY",
  ];
  const missing = REQUIRE.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`[reset] Missing required E2E env: ${missing.join(", ")}`);
    console.error(
      "[reset] Copy .env.example to .env.e2e and fill it with the dedicated " +
        "E2E Supabase project credentials, then run `pnpm e2e:reset --yes`.",
    );
    process.exit(1);
  }

  const env = process.env;
  const sql = postgres(env.E2E_DATABASE_URL, { ssl: "require" });
  const supabase = createClient(env.E2E_SUPABASE_URL, env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    // 0) Bring the schema up to the journal before touching any data.
    //
    // The reset truncates and reseeds, but it never migrated. A database that
    // was provisioned before a migration landed therefore kept serving the old
    // schema indefinitely, and the first symptom was a route 500 rather than a
    // reset failure: `column foundation_violations.first_commit_sha does not
    // exist` on the Drift page, because migrations 0009/0010 had never been
    // applied there (docs/14 entry 87). Migrating first makes "reset" mean
    // "current schema + fresh data" instead of "fresh data on last month's
    // schema". Additive and idempotent, so this is safe on every run.
    await applyMigrations(sql);

    // 1) Remove the previous E2E user (cascades to auth.identities via the admin API).
    const { data: existingUsers } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const stale = (existingUsers?.users ?? []).find((u) => u.email === SEED.userEmail);
    if (stale) {
      await supabase.auth.admin.deleteUser(stale.id);
      console.log(`[reset] Deleted previous E2E user ${stale.email} (${stale.id})`);
    }

    // 2) Wipe app tables.
    await sql`TRUNCATE TABLE ${sql(APP_TABLES)} RESTART IDENTITY CASCADE`;
    console.log("[reset] Truncated app tables");

    // 3) Create the E2E user (email confirmed so sign-in works immediately).
    const { data: created, error: createError } = await supabase.auth.admin.createUser({
      email: SEED.userEmail,
      password: SEED.userPassword,
      email_confirm: true,
    });
    if (createError || !created?.user) {
      throw new Error(`createUser failed: ${createError?.message ?? "no user returned"}`);
    }
    const userId = created.user.id;
    console.log(`[reset] Created E2E user ${SEED.userEmail} (${userId})`);

    // 4) Workspaces (ownerId = e2e user; fixed ids; createdAt ordered oldest->newest).
    const wsByKey = {};
    for (let i = 0; i < SEED.workspaces.length; i++) {
      const ws = SEED.workspaces[i];
      wsByKey[ws.key] = ws.id;
      await sql`
        INSERT INTO workspaces (id, name, owner_id, created_at)
        VALUES (${ws.id}, ${ws.name}, ${userId}, ${new Date(2026, 8, 1 + i).toISOString()})
      `;
    }
    console.log(`[reset] Seeded ${SEED.workspaces.length} workspaces`);

    // 5) Projects.
    for (const p of SEED.projects) {
      await sql`
        INSERT INTO projects (id, workspace_id, name, repo_url)
        VALUES (${p.id}, ${wsByKey[p.workspace]}, ${p.name}, ${p.repoUrl})
      `;
    }
    console.log(`[reset] Seeded ${SEED.projects.length} projects`);

    // 6) Connector credentials (encrypted with the app's encryption key).
    const tokenRows = [
      { ws: "connected", provider: "github", token: SEED.tokens.github, config: null },
      {
        ws: "connected",
        provider: "vercel",
        token: SEED.tokens.vercelMain,
        config: { teamId: "e2e-team", projectId: SEED.vercelProjectIds.main },
      },
      {
        ws: "connected",
        provider: "sentry",
        token: SEED.tokens.sentryGood,
        config: { org: SEED.sentryOrg, project: SEED.sentryProject },
      },
      { ws: "partial", provider: "github", token: SEED.tokens.github, config: null },
      {
        ws: "partial",
        provider: "vercel",
        token: SEED.tokens.vercelPartial,
        config: { teamId: "e2e-team", projectId: SEED.vercelProjectIds.partial },
      },
      {
        ws: "partial",
        provider: "sentry",
        token: SEED.tokens.sentryBad,
        config: { org: SEED.sentryBadOrg, project: SEED.sentryProject },
      },
    ];
    for (const row of tokenRows) {
      const encrypted = await encryptSecret(row.token, env.E2E_CREDENTIALS_ENCRYPTION_KEY);
      await sql`
        INSERT INTO connector_credentials (workspace_id, provider, access_token, config)
        VALUES (${wsByKey[row.ws]}, ${row.provider}, ${encrypted}, ${JSON.stringify(row.config)})
      `;
    }
    console.log(`[reset] Seeded ${tokenRows.length} encrypted connector credentials`);

    // 7) Locked Blueprint v1 for seeded projects (Blueprints + projects without "blueprint": none).
    const bpProjects = SEED.projects.filter((p) => p.blueprint !== "none");
    for (const p of bpProjects) {
      await sql`
        INSERT INTO blueprints (project_id, version, content, is_locked)
        VALUES (${p.id}, 1, ${SEED.blueprintContent}, true)
      `;
    }
    console.log(`[reset] Seeded ${bpProjects.length} locked Blueprints v1`);

    // 8) Preloaded drift data for the Revision Project so the Suggest-revision
    //    journey has a snapshot + deviation + commit history without a sync.
    const revisionProject = SEED.projects.find((p) => p.key === "revision");
    const revisionCommits = SEED.commits.revision;
    const SNAPSHOT_ID = "30000000-0000-0000-0000-000000000001";
    const DEVIATION_ID = "30000000-0000-0000-0000-000000000002";
    await sql`
      INSERT INTO snapshots (id, project_id, commit_sha, deployment_id, metadata, captured_at)
      VALUES (
        ${SNAPSHOT_ID},
        ${revisionProject.id},
        ${revisionCommits[0].sha},
        NULL,
        ${JSON.stringify({
          commits: revisionCommits.map(nominalCommit),
          deployments: [],
          errorGroups: [],
        })},
        ${new Date(Date.now() - 86400000).toISOString()}
      )
    `;
    await sql`
      INSERT INTO deviations (id, snapshot_id, score, threshold_exceeded, method)
      VALUES (${DEVIATION_ID}, ${SNAPSHOT_ID}, ${SEED.revisionScore}, true, 'lexical')
    `;
    for (const c of revisionCommits) {
      await sql`
        INSERT INTO commits (project_id, sha, message, author, committed_at, branch, changed_files, raw_url)
        VALUES (
          ${revisionProject.id}, ${c.sha}, ${c.message}, ${c.author},
          ${c.date}, 'main', ${c.files ?? []},
          ${`https://github.com/e2e-org/revision-repo/commit/${c.sha}`}
        )
      `;
    }
    console.log(`[reset] Seeded Revision Project preload (snapshot + deviation + ${revisionCommits.length} commits)`);

    console.log("[reset] Done. E2E seed is ready.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("[reset] Failed:", err?.message ?? err);
  process.exit(1);
});