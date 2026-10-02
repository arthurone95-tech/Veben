# Developer Documentation — Veben

## 1. Prerequisites
- Node.js 20+ and pnpm
- A Supabase project (database + auth) for local development
- Git

## 2. Local Setup
```bash
# Clone the repository
git clone https://github.com/arthurone95-tech/Veben
cd Veben

# Install dependencies
pnpm install

# Set up environment variables (copy .env.example to .env.local)
cp .env.example .env.local
# Fill in Supabase URL/keys, GitHub OAuth, and the credentials-encryption key.
# Every other variable is optional — the app runs without the premium keys
# (NVIDIA, PostHog, Sentry, Stripe, Resend) and shows clean "unavailable" states.

# Create the database schema (dev)
pnpm db:migrate    # apply committed migrations 0000-0010
# or, for a throwaway DB:  pnpm db:push

# Run the development server
pnpm dev
```
Visit `http://localhost:3000`.

> **Note on `pnpm db:migrate` and `pnpm db:push`:** `drizzle.config.ts` reads `process.env.DATABASE_URL` and loads no env file, and neither does Vitest — only Next and Playwright load one. Copying `.env.example` to `.env.local` is enough for `pnpm dev`, but the drizzle commands will fail with an empty connection string until `DATABASE_URL` is also present in the shell. Load it from the env file first, e.g. in PowerShell:
> ```powershell
> Get-Content .env.local | Where-Object { $_ -match '^\s*[A-Z_][A-Z0-9_]*\s*=' } |
>   ForEach-Object { $k, $v = $_ -split '=', 2; Set-Item -Path "Env:$($k.Trim())" -Value $v.Trim() }
> pnpm db:migrate
> ```
> Do not commit the value or paste it into a ticket, log or chat.

## 3. Scripts
| Script | Purpose |
| :--- | :--- |
| `pnpm dev` | Dev server (Turbopack) |
| `pnpm build` | Production build |
| `pnpm start` | Run the production build |
| `pnpm lint` / `pnpm lint:fix` | ESLint |
| `pnpm type-check` | `tsc --noEmit` |
| `pnpm test` | Vitest unit/integration tests (run once) |
| `pnpm test:watch` | Vitest watch mode |
| `pnpm e2e` | Playwright E2E (requires `.env.e2e`) |
| `pnpm e2e:ui` | Playwright in UI mode |
| `pnpm e2e:reset` | Reset + reseed the E2E database |
| `pnpm db:generate` | Generate a Drizzle migration |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:push` | Push schema directly (dev only) |

## 4. Testing
- **Unit/Integration:** Vitest + React Testing Library, jsdom, files in `tests/unit/`. Run with `pnpm test`. Tests must pass before merge.
- **E2E (Playwright):** specs in `tests/e2e/`. Requires a **dedicated** E2E Supabase project configured in `.env.e2e` (see `.env.example`); `global-setup.ts` fails fast if the `E2E_*` variables are missing and resets the database. A local mock server stubs GitHub/Vercel/Sentry APIs. Run with `pnpm e2e`.

## 5. Adding a New Connector (Integration)
1. Create a provider module under `lib/connectors/<provider>/index.ts` exposing an object that satisfies the connector contract (`authenticate`, `fetchData`, `normalize` — see `lib/connectors/types.ts`).
2. Add Zod schemas for the normalized output in `lib/connectors/schemas.ts` (`NormalizedCommitSchema`, `NormalizedDeploymentSchema`, `NormalizedErrorGroupSchema`, ...).
3. Wire the connector into the capture/inspection pipeline (`lib/engine/capture.ts`, `lib/engine/inspect.ts`) and surface it in `lib/actions/connections.ts` + the Connections UI.
4. Store retrieved tokens with `lib/connectors/credentials.ts` (encrypted).
5. Write unit tests with mocked API responses (see existing `vercel-connector.test.ts`, `connectors.test.ts`).

## 6. Modifying the Database Schema
1. Edit the schema file in `lib/db/schema.ts`.
2. Run `pnpm db:generate` to create a migration file and snapshot.
3. Review the generated SQL.
4. Run `pnpm db:migrate` to apply it to your dev database.
5. Commit both the schema and migration files together.

## 7. Code Style
- ESLint via `eslint-config-next` (`eslint.config.mjs`); `pnpm lint` must be clean (warnings acceptable; no errors). No Prettier/Husky/lint-staged are configured — rely on the lint/type-check/test trio before pushing.