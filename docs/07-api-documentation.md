# API Documentation — Veben

## 1. Overview
Veben does not expose a standalone REST API at a separate domain. The application interface is the Next.js app itself:

- **Public/inbound HTTP endpoints** are route handlers under `app/api` (webhooks, OAuth callbacks, cron).
- **Application logic** runs as Next.js **Server Actions** in `lib/actions/*` and is consumed by the UI on the same origin.
- Provider integrations (GitHub, Vercel, Sentry) are proxied **server-side** through `lib/connectors/*` — provider tokens never reach the browser.

## 2. Inbound Route Handlers

### Webhooks (receiving provider data)
| Route | Provider | Verification |
| :--- | :--- | :--- |
| `POST /api/webhooks/github` | GitHub push events | HMAC-SHA256 against `GITHUB_WEBHOOK_SECRET` (`x-hub-signature-256`) |
| `POST /api/webhooks/vercel` | Vercel deployment events | HMAC-SHA1 against `VERCEL_WEBHOOK_SECRET` (`x-vercel-signature`) |
| `POST /api/webhooks/sentry` | Sentry issue events | HMAC-SHA256 against `SENTRY_WEBHOOK_SECRET` (`x-sentry-signature`) |
| `POST /api/stripe/webhook` | Stripe billing events | `stripe.webhooks.constructEvent` signature verification |

Verification is constant-time (`crypto.timingSafeEqual`, `lib/webhooks/verify.ts`). Every received webhook is recorded in the `webhook_events` ledger (`provider`, `external_id` unique) for idempotency before processing (`lib/webhooks/process.ts`). Stripe events drive subscription sync (`lib/stripe/sync.ts`). GitHub/Vercel/Sentry events trigger As-Built capture and auto-inspection.

### Scheduled capture
| Route | Purpose |
| :--- | :--- |
| `GET /api/cron` | Vercel Cron (daily `0 0 * * *`, `vercel.json`). Captures As-Built snapshots for connected projects (+ optional auto-inspection). Requires `Authorization: Bearer <CRON_SECRET>`. |

### Connector OAuth (app-owned GitHub flow)
| Route | Purpose |
| :--- | :--- |
| `GET /api/connectors/github/oauth?ws=<workspaceId>` | Starts GitHub OAuth: stores a state cookie, redirects to GitHub authorize. |
| `GET /api/connectors/github/oauth/callback?code=...` | Verifies the state cookie, exchanges the code, encrypts the token (`CREDENTIALS_ENCRYPTION_KEY`), upserts `connector_credentials`, redirects to `/connections`. |

Vercel and Sentry are token-based (no OAuth); their tokens are stored via the Connections UI, not routes.

### Auth callback
| Route | Purpose |
| :--- | :--- |
| `GET /auth/callback?code=...` | Supabase OAuth PKCE exchange. Honors only relative `next`, falls back to `/projects`, redirects `/login?error=auth` on failure. |

## 3. Server Actions (application API)
All application mutations and reads that touch authenticated data run as server actions under `lib/actions/*`. Major modules:

- `auth.ts` — session state for the UI
- `profile.ts` — profile updates, password change
- `workspaces.ts` / `projects.ts` — workspace and project CRUD
- `blueprint.ts` — fetch/save/lock blueprint
- `revisions.ts` — create/apply revisions, NVIDIA revision suggestions
- `foundation.ts` — foundation rules (add/remove/activate) and violations
- `data.ts`, `sync.ts`, `history.ts` — As-Built data, manual sync, History timeline
- `inspect.ts` — run/manage inspections and traces
- `connections.ts` — connector status, probe/configure/revoke providers
- `billing.ts` — billing state, Stripe Checkout and Customer Portal
- `security.ts` — security settings

Server actions validate input with Zod, enforce ownership via `lib/db/access.ts`, and never trust client-supplied scoping values.

## 4. Standardized Connector Output (Zod Shapes)
Every connector output is validated at the boundary against the schemas in `lib/connectors/schemas.ts`:

- **`NormalizedCommitSchema`** — `{ id, sha, message, author, timestamp: date, repo, branch, changed_files: string[], raw_url: url }`
- **`NormalizedPullSchema`** — `{ id, number, title, description, state, sha, author, repo, raw_url: url }`
- **`NormalizedDeploymentSchema`** — `{ id, state, environment, url, commitSha, createdAt, meta? }`
- **`NormalizedErrorGroupSchema`** — `{ id, title, level, eventCount, release: string|null, status, permalink, firstSeenAt, lastSeenAt }`
- **`NormalizedShapeSchema`** — `{ commits?, pulls?, deployments?, errorGroups? }`
- **`GitHubRepoUrlSchema`** — parse/validate GitHub repo URLs into `{ owner, repo }`

## 5. Error Handling
- Connector/provider failures are mapped to typed, friendly errors (`lib/connectors/errors.ts`) — e.g. rate-limit responses surface as "Unavailable — API rate limit exceeded." without leaking internals.
- Webhook verification failures return `401` and are recorded in the ledger; duplicate events are skipped.
- Errors are captured by the app's own Sentry integration (`lib/monitoring.ts`) when `SENTRY_DSN` is configured, with sensitive-context redaction.