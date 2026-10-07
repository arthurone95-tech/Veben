# Technical Documentation — Veben

## 1. Core Stack
| Layer | Technology |
| :--- | :--- |
| **Frontend Framework** | Next.js 15 (App Router, `next@15.5.25`, Turbopack) |
| **Language** | TypeScript (strict mode) |
| **Styling** | Tailwind CSS v4 |
| **UI Components** | shadcn/ui on Base UI (`@base-ui/react`) |
| **Animations** | CSS + `tw-animate-css` (no animation library) |
| **Icons** | Lucide React |
| **Charts** | Recharts |
| **Backend Logic** | Next.js Server Actions (`lib/actions/*`) + Route Handlers |
| **Validation** | Zod (enforced at the connector boundary) |
| **Database** | PostgreSQL (Supabase) |
| **ORM / Query Builder** | Drizzle ORM |
| **Authentication** | Supabase Auth (Email/Password + GitHub OAuth) |
| **AI / LLM** | NVIDIA API (revision suggestions) + NVIDIA embeddings NIM (Deviation scoring) + NVIDIA chat model (Foundation rule refinement — optional, deterministic-first) — all env-gated, optional at runtime |
| **Scheduled Jobs** | Vercel Cron (`/api/cron`) + native route handlers (Inngest is out of scope, superseded) |
| **Hosting** | Vercel (Frontend/API) + Supabase (DB/Auth) |
| **Monitoring (App)** | Sentry (DSN-gated; `@sentry/nextjs`) |
| **Analytics (Product)** | PostHog (key-gated) |
| **Payments** | Stripe (Checkout + Customer Portal + webhook sync) |
| **Email** | Resend (key-gated; Foundation-violation alert emails the workspace owner on new violations) |
| **Testing Unit** | Vitest + React Testing Library (jsdom) |
| **Testing E2E** | Playwright |
| **CI/CD** | GitHub Actions (`.github/workflows/ci.yml`) |
| **Package Manager** | pnpm |

## 2. Folder Structure
```
veben/
├── app/
│   ├── (auth)/            # login, signup
│   ├── (dashboard)/       # protected app routes:
│   │   ├── projects/      # workspace + project management
│   │   ├── blueprint/     # editor/, revisions/, diff/
│   │   ├── drift/         # inspect/ — deviation dashboard + trace
│   │   ├── as-built/      # snapshots/, deployments/, runtime-errors/, inspections/, recent-commits/
│   │   ├── connections/   # GitHub / Vercel / Sentry connectors
│   │   ├── history/       # immutable revision + inspection log
│   │   └── settings/      # profile, workspace, projects, security, appearance, data privacy
│   ├── api/
│   │   ├── cron/          # Vercel Cron daily As-Built capture
│   │   ├── stripe/webhook/
│   │   ├── webhooks/      # github/, vercel/, sentry/
│   │   └── connectors/github/oauth/   # + callback/
│   ├── auth/callback/     # Supabase OAuth PKCE callback
│   ├── docs/              # public docs site (/docs)
│   └── (marketing)        # /, /pricing, /about, /contact, /blog, /security, /terms, /privacy, /cookies
├── components/
│   ├── ui/                # shadcn/ui (Base UI) primitives
│   ├── shared/            # brand, theme, status banner, deviation badge, etc.
│   ├── dashboard/         # page-level components
│   └── landing/           # landing + auth/marketing components
├── lib/
│   ├── db/                # Drizzle schema (lib/db/schema.ts)
│   ├── connectors/        # github/, vercel/, sentry/ + schemas, credentials, http
│   ├── ai/                # NVIDIA wrappers: revisions, embeddings (deviation), foundation refinement
│   ├── actions/           # server actions (auth, billing, blueprint, connections, data, foundation, history, inspect, profile, projects, revisions, security, sync, workspaces)
│   ├── engine/            # capture, inspect, deviation pipeline
│   └── webhooks/          # signature verification + processing pipeline
├── drizzle/               # migration files 0000-0008 + meta snapshots
├── jobs/                  # empty (Inngest superseded; use route handlers + Vercel Cron)
├── tests/
│   ├── unit/              # Vitest
│   └── e2e/               # Playwright specs + support (mock server, seed data)
├── config/
│   └── constants.ts       # APP_NAME, deviation thresholds, plans
└── .env.example           # documented environment variables
```

## 3. Environment Variables
All variables are documented in `.env.example` with usage notes.

- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Drizzle migrations:** `DATABASE_URL`
- **GitHub OAuth** (user login + connector): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
- **Connector credential encryption** (AES-256-GCM): `CREDENTIALS_ENCRYPTION_KEY` (32+ chars, same in every environment)
- **NVIDIA revisions:** `NVIDIA_REVISION_API_KEY` + `NVIDIA_REVISION_*` (serves a clean "unavailable" state when absent)
- **NVIDIA embeddings (Deviation):** `DEVIATION_EMBEDDINGS_ENABLED=true` + `NVIDIA_EMBEDDING_API_KEY` + `NVIDIA_EMBEDDING_*`; lexical fallback when off
- **NVIDIA Foundation refinement (optional):** `NVIDIA_FOUNDATION_API_KEY` + `NVIDIA_FOUNDATION_*` (default model `nvidia/nemotron-3-super-120b-a12b`). Deterministic evaluators decide most Foundation rules without AI; only `insufficient` verdicts are sent to the model, so the engine works fully without this key and never alerts on an unavailable model. Every provider call runs under a 12s ceiling (`lib/ai/provider-timeout.ts`) and every failure carries a distinct code logged under `[foundation:ai]`, so an outage is distinguishable from a model that had no opinion (docs/14).
- **Foundation evaluation evidence:** per evaluated commit the engine reads the changed-file paths/extensions, the commit message (message-rule only), and — for the secret rule — the bounded per-file diff excerpt (capped to 1024 chars/file via `PATCH_CAP_PER_FILE`) that sync/capture already fetch from `fetchGitHubCommitDetail`. Diff excerpts are used in memory, only for a credential-name assignment check on added lines, and are never persisted or logged; raw secret values are never stored or returned.
- **External APIs:** `VERCEL_API_TOKEN`, `SENTRY_AUTH_TOKEN`
- **Foundation resolution pass:** `FOUNDATION_RESOLUTION_MODE` (default `off`; `shadow` runs the pass without writing anything; `path` and `full` additionally apply resolutions during capture and write the same closed allowlist of deterministic families — extension/binary/technology denylist, technology allowlist, secret denylist — so `full` is not wider than `path` and `message_rule` and `ai_semantic` remain human decisions; any unrecognised value is treated as `off`). The pass reads the current repository tree at the newest snapshot's commit sha and decides each open violation from repository state only. A write requires a complete tree walk, a reachable default branch, a verified commit that descends from the recorded breach, and every one of the rule's predicates satisfied; it sets `status = 'resolved'` with a `resolution_evidence` proof and appends a `resolved` event in the same transaction. Anything short of that leaves the violation open. `shadow` is the rollback lever: switching back stops all writes without a deploy.
- **Webhook secrets:** `GITHUB_WEBHOOK_SECRET`, `VERCEL_WEBHOOK_SECRET`, `SENTRY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`
- **Cron:** `CRON_SECRET`
- **PostHog:** `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` (analytics is inert without them)
- **Sentry (own monitoring):** `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`
- **Stripe (billing):** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID`, `NEXT_PUBLIC_APP_URL`
- **Resend (email):** `RESEND_API_KEY`, `RESEND_FROM_ADDRESS`, `RESEND_FROM_NAME`
- **Supabase admin (server-only):** `SUPABASE_SERVICE_ROLE_KEY` (resolves the workspace owner's email for Foundation alert emails; `lib/supabase/admin.ts`)
- **E2E:** `E2E_*` block in `.env.e2e` (dedicated Supabase project; the suite refuses to run otherwise)
- ~~Inngest~~ (`INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`) — placeholders in `.env.example` only; Inngest is out of scope and the app never reads them.