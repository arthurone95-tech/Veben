# Developer Documentation — Veben

## 1. Prerequisites
- Node.js (v20+)
- pnpm (v9+)
- PostgreSQL (local via Docker or Supabase remote)
- Git

## 2. Local Setup
```bash
# Clone the repository
git clone https://github.com/your-org/veben.git
cd veben

# Install dependencies
pnpm install

# Set up environment variables (copy .env.example to .env.local)
cp .env.example .env.local
# Fill in the required API keys (GitHub, OpenAI, NVIDIA, Supabase, etc.)

# Set up the database
pnpm db:push  # This pushes the Drizzle schema to your local DB

# Seed initial data (optional)
pnpm db:seed

# Run the development server
pnpm dev
```
Visit `http://localhost:3000`.

## 3. Testing
- **Unit/Integration:** `pnpm test` (Vitest runs in watch mode).
- **E2E (UI):** `pnpm test:e2e` (Playwright opens headed browser).
- *Writing tests:* Place `*.test.ts` files next to the code they test (co-located) or inside `/tests`.

## 4. Adding a New Connector (Integration)
1.  Create a new file in `lib/connectors/[provider]/index.ts`.
2.  Implement the `ConnectorInterface`:
    ```typescript
    export interface ConnectorInterface {
      authenticate(config: AuthConfig): Promise<AuthResult>;
      fetchData(params: FetchParams): Promise<RawData>;
      normalize(raw: RawData): NormalizedShape;
    }
    ```
3.  Add the Zod schema for the normalized output in `lib/connectors/schemas.ts`.
4.  Register the connector in the `ConnectorFactory` at `lib/connectors/factory.ts`.
5.  Write integration tests using mocked API responses (VCR pattern).

## 5. Modifying the Database Schema
1.  Edit the schema file in `lib/db/schema.ts`.
2.  Run `pnpm db:generate` to create a migration file.
3.  Review the migration file.
4.  Run `pnpm db:migrate` to apply changes to the development DB.
5.  Commit both schema and migration files.

## 6. Code Style & Linting
- We use ESLint (with `@typescript-eslint`) and Prettier.
- Run `pnpm lint:fix` before committing.
- Git hooks (Husky) will run lint-staged on pre-commit.