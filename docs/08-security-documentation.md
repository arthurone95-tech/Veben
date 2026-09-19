# Security Documentation — Veben

## 1. Authentication & Session Management
- **Provider:** Supabase Auth (JWT-based, `@supabase/ssr`).
- **Strategies (implemented):** Email/Password (signup confirmation flow at the Supabase level) and **GitHub OAuth**. Google OAuth and magic links are not implemented.
- **OAuth flow:** PKCE exchange handled at `GET /auth/callback`, which only honors relative `next` targets.
- **Session Storage:** HTTP-only cookies refreshed in `middleware.ts`. The middleware protects `/projects`, `/blueprint`, `/drift`, `/as-built`, `/connections`, and `/api/connectors` and redirects authenticated users away from `/login` and `/signup`.
- **Password change:** re-verifies the current password before updating (`lib/actions/security.ts`).
- **MFA / TOTP:** not implemented (explicitly out of scope for the current phase).

## 2. Authorization
- **Model:** single-owner workspaces — no role hierarchy. `workspaces.owner_id` owns the workspace; access helpers in `lib/db/access.ts` (`getOwnedWorkspaces`, `getOwnedWorkspaceOrNull`, `getProjectWithAccess`, `getSubscriptionForUser`) scope every query to the authenticated user on the server.
- **Row Level Security:** RLS policies exist in the migrations (owner-based `SELECT`/`INSERT`/`UPDATE`/`DELETE`). The app's server role bypasses RLS, so ownership checks in application code are the operationally enforced boundary; RLS is defense-in-depth for Supabase-role access.
- **GitHub OAuth scope:** the app requests the minimum scope for reading public profile + commits it needs: **`read:user`** (no `repo` scope). `repo`/`repo:read`/`pull_requests:read` are not requested — the connector is strictly read-only.

## 3. Secrets Management
- **Provider API tokens** (GitHub, Vercel, Sentry) are encrypted at rest with **AES-256-GCM** via WebCrypto PBKDF2 (`lib/connectors/credentials.ts`), keyed by `CREDENTIALS_ENCRYPTION_KEY` (32+ chars; must be identical across environments so stored tokens can be decrypted).
- **Environment Variables:** managed in Vercel (encrypted at rest); `.env.example` documents placeholders only. `.env.local` and `.env.e2e` are git-ignored.
- **Never log secrets:** logging/monitoring redacts fields matching `/token|secret|key/i` (`lib/monitoring.ts`).
- **Service-role client:** `lib/supabase/admin.ts` creates a server-only Supabase admin client (gated on `SUPABASE_SERVICE_ROLE_KEY`, never imported from client code). It is used only to resolve a workspace owner's email for the Foundation-violation alert; when the key is absent the lookup (and therefore the alert) is skipped silently.

## 4. Threat Modeling (implemented mitigations)
- **Injection Attacks:** Drizzle ORM parameterization + Zod validation prevents SQL injection.
- **XSS:** Next.js escapes JSX by default; user Markdown is rendered through `react-markdown` with `rehype-sanitize`.
- **CSRF:** Supabase SSR session cookies are HTTP-only with SameSite settings from the Supabase client; state cookies (e.g. GitHub OAuth) are validated before use.
- **Webhook Spoofing:** all inbound webhooks verify signatures before processing (constant-time `timingSafeEqual`): GitHub HMAC-SHA256, Vercel HMAC-SHA1, Sentry HMAC-SHA256, Stripe signature verification (`lib/webhooks/verify.ts`).
- **Rate limiting:** no app-level rate-limiting middleware. Inbound automation is restricted to provider webhooks + a bearer-token cron; provider rate limits are surfaced as friendly errors. Rate limiting for auth endpoints is delegated to Supabase.
- **Credential handling:** connector tokens never reach the browser; access is proxied server-side.

## 5. Data Retention & Privacy
- **Policy:** user data is deleted on account termination (aligned with GDPR/CCPA); an in-app account-deletion flow is not yet surfaced — deletion currently requires direct action.
- We store metadata only (SHA, author, message, deployment state, error-group aggregates) — never code files, prompts, or raw payloads beyond what a provider sends and is recorded in the webhook ledger.
- Usage analytics (PostHog) is opt-out by default via the privacy preference; identities are hashed server-side.