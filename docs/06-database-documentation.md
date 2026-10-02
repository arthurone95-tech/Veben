# Database Documentation — Veben

## 1. Technology
- **Engine:** PostgreSQL (via Supabase).
- **ORM:** Drizzle ORM. Schema source of truth: `lib/db/schema.ts`.
- **Migrations:** Drizzle Kit. Migrations are generated with `pnpm db:generate`, reviewed, and applied with `pnpm db:migrate`. `pnpm db:push` is available for throwaway dev databases. Applied state is tracked server-side in the `__drizzle_migrations` table (not committed to the repo); migrations are applied per environment on demand.
- **Current migrations:** `drizzle/0000`–`0010` (11 migrations, incl. pgvector extension, RLS policies, the Foundation foundation_violations rework in `0007`/`0008`, the Foundation resolution lifecycle in `0009`, and the breach-cycle log in `0010`).
- **Migration hygiene:** an index that exists in a migration but is missing from `lib/db/schema.ts` is unmanaged drift — `db:generate` diffs the schema against the newest snapshot, not against the database, so it will emit a `CREATE INDEX` for a name that already exists and fail on apply. Any index added by hand must be declared in `schema.ts` and re-stated with `CREATE INDEX IF NOT EXISTS` in the migration that adopts it. `tests/unit/foundation-schema-migration.test.ts` enforces this for the Foundation tables.
- **Validation:** Zod validates connector input at the boundary; Drizzle parameterizes queries.

## 2. Tables

### `workspaces`
- `id` (uuid, pk), `name` (text, not null), `owner_id` (uuid, not null -> auth.users), `created_at` (timestamp)

### `projects`
- `id` (uuid, pk), `workspace_id` (uuid, fk -> workspaces), `name` (text, not null), `repo_url` (text, nullable), `created_at` (timestamp)

### `blueprints`
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `version` (integer, not null — auto-increments on Revision), `content` (text, not null — the validated intent), `is_locked` (boolean, default false), `created_at` (timestamp)

### `revisions` (immutable log of intent changes)
- `id` (uuid, pk), `blueprint_id` (uuid, fk -> blueprints), `previous_content` (text, not null), `new_content` (text, not null), `reason` (text, not null — human-written explanation), `trigger_commit_sha` (text, nullable), `created_at` (timestamp)

### `foundations` (non-negotiable rules)
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `rule` (text, not null), `is_active` (boolean, default true), `created_at` (timestamp)

### `foundation_violations` (rule results — deterministic engine, Phase 3)
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `foundation_id` (uuid, nullable, fk -> foundations), `snapshot_id` (uuid, nullable, fk -> snapshots — the latest scan that touched the row), `commit_sha` (text, not null — legacy alias of `first_commit_sha`), `rule` (text, not null — denormalized rule text at breach time), `status` (text, default "open" — lifecycle: open -> satisfied | resolved | superseded; `satisfied` is a detection state and `resolved` is the proof-bearing terminal state, and a legacy `satisfied` row is never relabelled `resolved`), `verdict` (text, default "violated" — satisfied | violated | insufficient), `method` (text, default "deterministic" — deterministic | ai), `summary` (text, nullable — human explanation of the verdict), `matched_files` (jsonb — file-path evidence), `evidence` (jsonb — minimal supportable evidence), `created_at`, `updated_at`.
- **Detection anchor (immutable, migration `0009`):** `detected_at` (timestamp, not null, default now), `first_commit_sha` (text — the commit that first breached, never rewritten), `latest_commit_sha` (text — the most recent breaching commit), `detection_snapshot_id` (uuid, nullable, fk -> snapshots — split from `snapshot_id`, which tracks the latest scan and therefore drifts), `cycle` (integer, default 1 — the breach cycle this row belongs to, counted per rule from 1; a reopen starts a new row with the next number rather than rewriting the previous one).
- **Resolution proof (migration `0009`):** `resolved_at` (timestamp, nullable), `resolved_by` (text, nullable — `current_state` or `user:<id>`), `resolution_commit_sha` (text, nullable — the commit whose scan triggered the attempt), `resolution_snapshot_id` (uuid, nullable, fk -> snapshots), `resolution_method` (text, nullable — `current_state` | `human`), `resolution_evidence` (jsonb, nullable — the proof, including the examined path set; never raw file content), `resolution_note` (text, nullable — required human reason for a manual resolution). A violation counts as resolved only when `status = 'resolved'` **and** `resolved_at` and `resolution_method` are both set.
- Indexes: partial unique `foundation_violations_one_open_idx` on (`foundation_id`) where `status = 'open'` (at most one open record per rule); `foundation_violations_project_created_idx` on (`project_id`, `created_at`); `foundation_violations_project_status_idx` on (`project_id`, `status`). Only `violated` verdicts are persisted; `insufficient` verdicts are reported but never stored as violations. `evidence` and `matched_files` are metadata-only: commits carry `sha`/`message`/`changed_files`; matched files are paths. The engine also inspects a bounded (1024-char/file) diff excerpt for credential-name assignments at evaluation time, but that excerpt and any raw secret value are held in memory only — never written to `evidence`, `matched_files`, `summary`, `resolution_evidence`, or logs. Migrations `0007` (verdict/method/summary/matched_files/evidence/updated_at + partial unique index), `0008` (drop legacy `match_kind`/`matched` columns and the old dedupe index), `0009` (detection anchor + resolution proof columns, backfilled from `created_at`/`commit_sha`/`snapshot_id`; adopts `foundation_violations_project_created_idx`, which `0003` had created in SQL only).

### `foundation_violation_events` (breach-cycle log, migration `0010`)
- `id` (uuid, pk), `violation_id` (uuid, not null, fk -> foundation_violations), `project_id` (uuid, not null, fk -> projects — carried so project-scoped history needs no join), `cycle` (integer, not null, default 1), `event` (text, not null — `detected` | `resolution_attempted` | `resolved` | `reopened` | `superseded`), `commit_sha` (text, nullable), `method` (text, nullable), `evidence` (jsonb, nullable — event-specific proof, never raw file content), `note` (text, nullable), `created_at` (timestamp, not null, default now). Indexes: `foundation_violation_events_violation_idx` on (`violation_id`, `created_at`) and `foundation_violation_events_project_idx` on (`project_id`, `created_at`). Append-only by contract of the writer: there is no update or delete path for this table. This is what makes `open -> resolved -> open` non-destructive, because the previous cycle's detection evidence, resolution proof and reopen reason stay readable.


### `snapshots` (As-Built)
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `commit_sha` (text, not null), `deployment_id` (text, nullable), `metadata` (jsonb — normalized connector data), `captured_at` (timestamp)

### `commits`
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `sha` (text, not null), `message` (text, not null), `author` (text, not null), `committed_at` (timestamp, not null), `branch` (text, not null), `changed_files` (text[], not null), `raw_url` (text, nullable), `created_at`. Unique index on (`project_id`, `sha`).

### `deployments`
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `external_id` (text, not null), `state` (text, not null), `environment` (text, nullable), `url` (text, nullable), `commit_sha` (text, nullable), `deployed_at` (timestamp, nullable), `created_at`. Unique index on (`project_id`, `external_id`).

### `error_groups` (Sentry runtime errors)
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `external_id` (text, not null), `title` (text, not null), `level` (text, nullable), `event_count` (integer, default 0), `release` (text, nullable), `status` (text, nullable), `permalink` (text, nullable), `first_seen_at`, `last_seen_at`, `created_at`. Unique index on (`project_id`, `external_id`).

### `webhook_events` (idempotency ledger)
- `id` (uuid, pk), `provider` (text, not null), `event_type` (text, not null), `external_id` (text, not null), `payload` (jsonb, nullable), `status` (text, default "received"), `error` (text, nullable), `processed_at`, `created_at`. Unique index on (`provider`, `external_id`).

### `deviations` (calculated drift events)
- `id` (uuid, pk), `snapshot_id` (uuid, fk -> snapshots, not null), `score` (double precision, not null — 0 to 1), `threshold_exceeded` (boolean, default false), `method` (text, default "lexical" — "lexical" or "embeddings": which comparison produced the score), `triggered_inspection_id` (uuid, nullable -> inspections), `created_at`

### `deviation_embeddings` (pgvector cache)
- `id` (uuid, pk), `model` (text, not null), `dim` (integer, not null), `content_hash` (text, not null), `vector` (`vector(2048)`, not null — pgvector), `created_at`. Unique index on (`model`, `content_hash`). Backs the env-gated embeddings Deviation pipeline (`DEVIATION_EMBEDDINGS_ENABLED`).

### `inspections` (causal unraveling)
- `id` (uuid, pk), `deviation_id` (uuid, nullable, fk -> deviations), `project_id` (uuid, nullable, fk -> projects), `commit_sha` (text, nullable), `source` (text, default "drift", not null), `trace_graph` (jsonb — Intent → Evidence → Code → Deployment → Runtime Error chain), `resolved` (boolean, default false), `resolved_reason` (text, nullable), `resolved_at`, `created_at`

### `connector_credentials` (encrypted)
- `id` (uuid, pk), `workspace_id` (uuid, fk -> workspaces), `provider` (text, not null — "github", "vercel", "sentry"), `access_token` (text, not null — encrypted at rest), `refresh_token` (text, nullable), `config` (jsonb, nullable), `created_at`

### `user_subscriptions` (Stripe billing)
- `id` (uuid, pk), `user_id` (uuid, not null), `stripe_customer_id` (text), `stripe_subscription_id` (text, not null), `stripe_price_id` (text), `status` (text, default "incomplete"), `current_period_start`, `current_period_end`, `cancel_at_period_end` (boolean, default false), `created_at`, `updated_at`. Unique index on (`stripe_subscription_id`) + indexes on (`user_id`), (`stripe_customer_id`).

## 3. Row Level Security (RLS)
- RLS policies exist in migrations (owner-based `SELECT`/`INSERT`/`UPDATE`/`DELETE`) for the tenant tables.
- **Important:** the application's server role connects with a role that bypasses RLS, so multi-tenant isolation is additionally enforced in application code via ownership helpers in `lib/db/access.ts` (`getOwnedWorkspaces`, `getOwnedWorkspaceOrNull`, `getProjectWithAccess`, `getSubscriptionForUser`). RLS remains a defense-in-depth layer for role-based access via the Supabase API, not the sole boundary.

## 4. Schema Changes
1. Edit `lib/db/schema.ts`.
2. Run `pnpm db:generate` to create a migration file (+ meta snapshot).
3. Review the generated SQL.
4. Apply with `pnpm db:migrate` per environment (dev, E2E, staging, production).
5. Commit the schema and migration files together.