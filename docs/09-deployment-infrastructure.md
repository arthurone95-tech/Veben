# Deployment / Infrastructure Documentation — Veben

## 1. Hosting Strategy
- **Frontend + API:** Vercel (Production, Preview, Development branches).
- **Database + Auth:** Supabase (Managed PostgreSQL).
- **Background Workers:** Inngest (Serverless functions running on Vercel edge or dedicated nodes).

## 2. Environments
| Environment | URL | Purpose |
| :--- | :--- | :--- |
| **Development** | `localhost:3000` | Local testing with local Supabase instance or staging DB. |
| **Staging** | `staging.veben.app` | Pre-production testing. Connected to staging Supabase. |
| **Production** | `veben.app` | Live customer-facing environment. |

## 3. CI/CD Pipeline (GitHub Actions)
*Trigger: On push to `main` or PR opened.*

**Jobs:**
1. **Lint:** `pnpm lint` (ESLint + Prettier).
2. **Type Check:** `pnpm type-check` (tsc --noEmit).
3. **Unit Test:** `pnpm test` (Vitest).
4. **Build:** `pnpm build` (Next.js build).
5. **E2E Test:** `pnpm test:e2e` (Playwright against Vercel Preview URL).
6. **Deploy:** Vercel automatically deploys preview for PRs and production for `main` commits.

## 4. Database Migrations (The Drizzle Way)
- **Dev:** `pnpm db:push` (pushes schema directly to local/remote DB without migration files - safe for dev).
- **Production:** Generate migration file (`drizzle-kit generate`), review it, then run `drizzle-kit migrate`.
- *Rollback Strategy:* Keep a backup of the previous migration file and run the `down` step manually.

## 5. Docker (Readiness)
- Keep a `Dockerfile` in the root for local reproducibility.
- Do not use Docker in production initially (rely on Vercel's serverless).
- If we later need to self-host or move to AWS, the Dockerfile is ready.