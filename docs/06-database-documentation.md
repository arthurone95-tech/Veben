# Database Documentation — Veben

## 1. Technology
- **Engine:** PostgreSQL (via Supabase).
- **ORM:** Drizzle ORM. Schema source of truth: `lib/db/schema.ts`.
- **Migrations:** Drizzle Kit. Migrations are generated with `pnpm db:generate`, reviewed, and applied with `pnpm db:migrate`. `pnpm db:push` is available for throwaway dev databases. Applied state is tracked server-side in the `__drizzle_migrations` table (not committed to the repo); migrations are applied per environment on demand.
- **Current migrations:** `drizzle/0000`–`0006` (7 migrations, incl. pgvector extension and RLS policies).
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

### `foundation_violations`
- `id` (uuid, pk), `project_id` (uuid, fk -> projects), `foundation_id` (uuid, nullable, fk -> foundations), `snapshot_id` (uuid, nullable, fk -> snapshots), `commit_sha` (text, not null), `match_kind` (text, not null), `matched` (text, not null), `rule` (text, not null), `status` (text, default "open"), `created_at`. Unique index on (`commit_sha`, `foundation_id`, `match_kind`).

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