# Security Documentation — Veben

## 1. Authentication & Session Management
- **Provider:** Supabase Auth (JWT-based).
- **Strategies:** Email/Password (with magic link fallback), Google OAuth, GitHub OAuth.
- **Session Storage:** HTTP-only cookies (managed by Supabase `createClient()`).
- **MFA:** Planned for Phase 2 (enterprise).

## 2. Authorization (RBAC + RLS)
- **Roles:** Owner, Admin, Member, Viewer (per Workspace).
- **Row Level Security:** Strictly enforced at the PostgreSQL level. All queries are filtered by `workspace_id` and user membership.
- **API Token Scopes:** When connecting GitHub/Vercel, we request the **minimum scopes**:
  - `repo:read` (for code)
  - `repo:status` (for commit statuses)
  - `pull_requests:read` (for PR metadata)
  - *We explicitly do NOT request `repo:write` or `admin` scopes.*

## 3. Secrets Management
- **Provider API Tokens:** Stored encrypted in the database using `pgcrypto` (or Supabase Vault) with AES-256-GCM.
- **Environment Variables:** Managed securely in Vercel (encrypted at rest).
- **Never Log Secrets:** All logging pipelines filter out any field matching `/token|secret|key/i`.

## 4. Threat Modeling (V1 Mitigations)
- **Injection Attacks:** Drizzle ORM + Zod validation prevents SQL injection.
- **XSS:** Next.js automatically escapes JSX. Markdown rendering uses sanitized libraries (`rehype-sanitize`).
- **CSRF:** Supabase handles CSRF protection via SameSite Lax cookies.
- **Webhook Spoofing:** Verify signatures using the provider's webhook secret before processing.

## 5. Data Retention & Privacy
- User data is deleted upon account termination (GDPR/CCPA compliant).
- We do not store code files—only metadata (SHA, author, message).