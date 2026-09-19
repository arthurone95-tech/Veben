# Veben

A semantic connective layer for software development. Veben does not host code, databases, or models. It sits on top of existing tools and weaves their data together using human intent as the master thread.

You write a **Blueprint** (your locked product intent), Veben watches your connected GitHub / Vercel / Sentry activity, measures **Deviation** between intent and reality, lets you **Inspect** the causal chain behind a drift, and keeps an immutable **History** of revisions and inspections.

## Stack

- Next.js 15 (App Router) + TypeScript (strict)
- Tailwind CSS v4 + shadcn/ui (Base UI)
- PostgreSQL via Supabase, Drizzle ORM
- Vitest + React Testing Library, Playwright E2E
- pnpm

## Current status

Phase 0–3 are complete (Foundation, Connective Tissue, Inspection Engine, Intelligence & Refinement). Phase 4 (Beta & Commercialization) is in progress: UI polish, History, and Stripe billing are implemented; the beta/waitlist and feedback loop are the remaining work. See `docs/12-roadmap-project-plan.md`.

## Development

```bash
pnpm install
cp .env.example .env.local   # then fill in your Supabase + GitHub OAuth credentials
pnpm dev                     # http://localhost:3000
```

Only the Supabase keys and `CREDENTIALS_ENCRYPTION_KEY` are required to run the core app. Everything else (NVIDIA, PostHog, Sentry, Stripe, Resend) is optional and shows a clean "unavailable" state when its key is missing.

## Scripts

| Script | Purpose |
| :--- | :--- |
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build |
| `pnpm start` | Run the production build |
| `pnpm lint` / `pnpm lint:fix` | ESLint |
| `pnpm type-check` | TypeScript check (`tsc --noEmit`) |
| `pnpm test` / `pnpm test:watch` | Vitest unit tests |
| `pnpm e2e` / `pnpm e2e:ui` | Playwright E2E (needs `.env.e2e`) |
| `pnpm e2e:reset` | Reset + reseed the E2E database |
| `pnpm db:generate` | Generate a Drizzle migration |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:push` | Push schema directly to the database (dev only) |

## Documentation

See `docs/` for the approved project documentation, and the public docs site at `/docs`.