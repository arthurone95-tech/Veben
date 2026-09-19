# Deployment / Infrastructure Documentation — Veben

## 1. Hosting Strategy
- **Frontend + API:** Vercel (Production, Preview per PR, Development branches).
- **Database + Auth:** Supabase (Managed PostgreSQL).
- **Scheduled work:** Vercel Cron (`vercel.json`, daily `0 0 * * *`) + native route handlers. Inngest is out of scope (superseded by approved decision).

## 2. Environments
| Environment | URL | Purpose |
| :--- | :--- | :--- |
| **Development** | `localhost:3000` | Local testing against a Supabase project. |
| **Preview** | `<deployment>.vercel.app` (per PR) | CI + manual review of pull requests. |
| **Production** | `veben.vercel.app` (current live alias) | Live customer-facing environment. `veben.app` is the intended custom domain once DNS/config is finalized. |

## 3. CI/CD Pipeline (GitHub Actions)
Workflow: `.github/workflows/ci.yml`. Triggers on push to `main` and on every pull request. Runs with Node 22 + pnpm (cached).

**Jobs:**
1. **Lint:** `pnpm lint` (ESLint).
2. **Type Check:** `pnpm type-check` (`tsc --noEmit`).
3. **Unit Test:** `pnpm test` (Vitest).
4. **Build:** `pnpm build` (Next.js production build).
5. **E2E:** `pnpm e2e` (Playwright against the built production server, `E2E_PREVIEW=1`), gated on the `E2E_*` secrets being set so PRs still get a green signal without them. Runs `pnpm db:migrate` against the E2E database first; uploads `playwright-report` as an artifact on failure.

**Deploy:** Vercel automatically deploys previews for PRs and production for `main` commits (Vercel-managed, not part of the GitHub Actions workflow).

## 4. Database Migrations (The Drizzle Way)
- **Dev/throwaway databases:** `pnpm db:push` pushes the schema directly.
- **Real environments (dev, E2E, staging, production):** `pnpm db:generate` produces a migration file (committed to `drizzle/`), then `pnpm db:migrate` applies it per environment. The CI E2E job migrates its own E2E database automatically.
- **Rollback:** no automatic down-migrations; roll back by authoring the inverse migration manually and applying it. Keep schema and migration changes in the same commit.

## 5. Containerization
- No `Dockerfile` exists in the repo. Docker is not used in production (relying on Vercel's serverless runtime). Self-hosted/enterprise container deployment is a Phase 5 goal only, not current infrastructure.

## 6. Monitoring & Observability
- **App errors (own):** Sentry (`@sentry/nextjs`) initialized in `instrumentation.ts`, gated on `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN`; source-map uploads gated on `SENTRY_AUTH_TOKEN`.
- **Product analytics:** PostHog, gated on `NEXT_PUBLIC_POSTHOG_KEY`/`NEXT_PUBLIC_POSTHOG_HOST`, with user opt-out and hashed identities.
- Both are inert when their keys are absent, so the app runs and deploys without them.