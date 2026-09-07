# Veben

A semantic connective layer for software development. Veben does not host code, databases, or models. It sits on top of existing tools and weaves their data together using human intent as the master thread.

## Stack

- Next.js 15 (App Router) + TypeScript (strict)
- Tailwind CSS v4 + shadcn/ui (Base UI)
- PostgreSQL via Supabase, Drizzle ORM
- Vitest + React Testing Library
- pnpm

## Development

```bash
pnpm install
cp .env.example .env.local   # then fill in your credentials
pnpm dev                     # http://localhost:3000
```

## Scripts

| Script | Purpose |
| :--- | :--- |
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build |
| `pnpm start` | Start the production server |
| `pnpm lint` | ESLint |
| `pnpm lint:fix` | ESLint with autofix |
| `pnpm type-check` | TypeScript check (`tsc --noEmit`) |
| `pnpm test` | Vitest unit tests |
| `pnpm db:generate` | Generate a Drizzle migration |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:push` | Push schema directly to the database |

## Phase 0 (current)

Technical foundation only. No product features are implemented yet.

## Documentation

See `docs/` for the approved project documentation.