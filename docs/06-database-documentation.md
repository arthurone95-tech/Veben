# Database Documentation — Veben

## 1. Technology
- **Engine:** PostgreSQL (via Supabase)
- **Migration Tool:** Drizzle Kit (`drizzle-kit push` for dev, `generate` for migrations)
- **Abstraction:** Drizzle ORM with Zod validation for schema enforcement.

## 2. Core Tables & Relationships

### `workspaces`
- `id` (uuid, pk)
- `name` (text)
- `owner_id` (uuid, fk -> auth.users)
- `created_at` (timestamp)

### `projects`
- `id` (uuid, pk)
- `workspace_id` (uuid, fk -> workspaces)
- `name` (text)
- `repo_url` (text, nullable)

### `blueprints`
- `id` (uuid, pk)
- `project_id` (uuid, fk -> projects)
- `version` (integer) *-- Auto-increments on Revision*
- `content` (text) *-- The plain English intent*
- `is_locked` (boolean)
- `created_at` (timestamp)

### `revisions` (Immutable Log of Intent Changes)
- `id` (uuid, pk)
- `blueprint_id` (uuid, fk -> blueprints)
- `previous_content` (text)
- `new_content` (text)
- `reason` (text) *-- Human-written explanation*
- `trigger_commit_sha` (text, nullable) *-- The commit that forced this revision*
- `created_at` (timestamp)

### `foundations` (Non-Negotiable Rules)
- `id` (uuid, pk)
- `project_id` (uuid, fk -> projects)
- `rule` (text) *-- e.g., "No plaintext passwords"*
- `is_active` (boolean)

### `snapshots` (As-Built)
- `id` (uuid, pk)
- `project_id` (uuid, fk -> projects)
- `commit_sha` (text)
- `deployment_id` (text, nullable)
- `metadata` (jsonb) *-- Normalized connector data*
- `captured_at` (timestamp)

### `deviations` (Calculated Drift Events)
- `id` (uuid, pk)
- `snapshot_id` (uuid, fk -> snapshots)
- `score` (float) *-- 0 to 1 (1 = total drift)*
- `threshold_exceeded` (boolean)
- `method` (text) *-- 'lexical' or 'embeddings': the comparison method actually used to compute this score*
- `triggered_inspection` (uuid, nullable -> inspections)

### `inspections` (Causal Unraveling)
- `id` (uuid, pk)
- `deviation_id` (uuid, fk -> deviations)
- `trace_graph` (jsonb) *-- The Intent -> Prompt -> Code chain*
- `resolved` (boolean)

### `connector_credentials` (Encrypted)
- `id` (uuid, pk)
- `workspace_id` (uuid, fk -> workspaces)
- `provider` (text) *-- 'github', 'vercel', etc.*
- `access_token` (text) *-- Encrypted at rest*
- `refresh_token` (text, nullable)

## 3. Row Level Security (RLS)
- Enable RLS on all tables.
- Policies enforce that users can only read/write data belonging to their `workspace_id` (via `auth.uid()` joins).