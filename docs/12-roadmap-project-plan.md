# Project Plan / Roadmap — Veben

> Reconciled 2026-09-19 against the actual project state (git HEAD `7f823f8`) and the approved phase documents. Completed items reflect what was really built and validated; deferred items are marked and explained.

## Phase 0: Foundation (Weeks 1-2) — COMPLETED
- [x] Define core terminology (Blueprint, Deviation, etc.) — `docs/02`.
- [x] Setup monorepo structure (or simple root) — chosen: simple root app.
- [x] Configure Next.js 15, Tailwind, shadcn/ui — `next@15.5.25`, Tailwind 4, base-ui/shadcn components.
- [x] Setup Supabase project, Drizzle ORM, and initial migrations — `drizzle/0000`.
- [x] Setup GitHub repo + GitHub Actions (CI) — `.github/workflows/ci.yml`: lint, type-check, unit test, build, and E2E (gated on secrets).
- [x] Environment config (dev/staging/prod) — `.env.example`; envs managed in Vercel/Supabase (docs/09).

## Phase 1: The Connective Tissue (Weeks 3-4) — COMPLETED
- [x] Build Supabase Auth (Login, Signup, GitHub OAuth for login).
- [x] Build Workspace/Project creation flow (UI + DB).
- [x] Build **GitHub Connector** (OAuth for API access, fetch commits/pulls).
- [x] Build the **Blueprint Editor** (Markdown + Lock/Unlock + Revision log + Foundation rules).
- [x] Implement basic `Deviation` calculation (lexical semantic comparison between Blueprint text and commit messages).

**Deliverable:** Met — user can connect GitHub, write a Blueprint, and see a "Deviation Score" on a dashboard. Two fix-rounds (UAT + audit) completed and browser-verified.

## Phase 2: The Inspection Engine (Weeks 5-6) — COMPLETED
- [x] Implement GitHub Webhook receiver (Next.js route handler + `webhook_events` ledger).
- [x] Build **Vercel Connector** (token-based; fetch latest deployment status).
- [x] Build **Sentry Connector** (token-based; fetch recent error groups).
- [x] Implement the **As-Built** snapshot creation (Vercel Cron `/api/cron` + on-demand "Capture now").
- [x] Build the **Inspect** UI: the "Causal Trace" — Intent → Reason/Evidence → Code → Deployment → Runtime Error.
- [x] ~~Setup **Inngest** for background webhook handling~~ — **SUPERSEDED by approved decision** (docs/15 §0.1): native Next.js route handlers + Vercel Cron + in-database `webhook_events` ledger. Inngest remains out of scope.

**Deliverable:** Met — user clicks "Inspect" on a high Deviation and sees the causal chain (commit evidence; explicit "No prompt evidence captured" when the original prompt is unavailable).

## Phase 3: Intelligence & Refinement (Weeks 7-8) — COMPLETED
- [x] Integrate **NVIDIA API** to auto-generate Revision suggestions (env-gated on `NVIDIA_REVISION_API_KEY`; clean "unavailable" state without the key).
- [x] Embeddings-based **Deviation** rework (vector similarity; supersedes the Phase 1 lexical heuristic; pgvector-cached, gated by `DEVIATION_EMBEDDINGS_ENABLED` with lexical fallback).
- [x] Build the **Foundation** rules engine (deterministic-first evidence-driven evaluation of commits against non-negotiable rules, verdicts `satisfied | violated | insufficient`, optional NVIDIA refinement of `insufficient` results; `foundations` + `foundation_violations` tables; replaced the original keyword-substring matcher in Phase 3).
- [x] Add **PostHog** analytics (opt-out privacy preference; hashed identities).
- [x] Add **Sentry** (our own) for error monitoring (DSN-gated).
- [x] Comprehensive E2E tests (Playwright) + the GitHub Actions CI workflow (10 E2E specs across auth, blueprint, drift, foundation, revision, as-built, settings, a11y, workspace/project).

**Deliverable:** Met — auto-suggested Revisions, Foundation violation alerts, error monitoring + product analytics, and E2E coverage are implemented. Note: NVIDIA embeddings/revisions and the analytics/monitoring features are key-gated and activate in a given environment only when the corresponding keys are configured.

**Note (approved-decision boundary):** the AI Connector (pulling prompt history / tool-call reasoning from the development session — `docs/02` Module B) is NOT in the approved Phase 3 list and stays out of scope; prompt evidence remains manual ("Attach reasoning").

## Phase 4: Beta & Commercialization (Weeks 9-12) — IN PROGRESS
- [x] UI polish (dark/light mode, responsive incl. landing mobile nav, accessibility pass) — Stage 1 UI/UX audit + polish completed.
- [x] History nav (revisions + inspections log) — full History page shipped.
- [x] Set up **Stripe** for subscriptions (Free + Pro; Checkout, Customer Portal, webhook sync, dashboard billing page). Requires test keys; not yet live.
- [x] Set up **Resend** for transactional emails — utility + templates implemented; the Foundation-violation alert now emails the workspace owner when new violations are detected (key-gated on `RESEND_API_KEY`, best-effort). Invitation email remains unwired (no multi-user/invite flow yet).
- [x] Write Public User Documentation and API Documentation — public docs site at `/docs` (9 articles) plus the reconciled `docs/` set.
- [ ] Open Beta waitlist -> Invite 50 users — not started (pending).
- [ ] Collect feedback on Deviation Thresholds and UX — not started (pending).

**Remaining before/at beta (owner-driven):** activate NVIDIA, PostHog, Sentry, Stripe, and Resend keys in the target environment (verify the sender domain in Resend, and set `SUPABASE_SERVICE_ROLE_KEY` there so Foundation alert emails can resolve the owner); point the `veben.app` domain at the Vercel deployment; then open the beta/waitlist. The seeded-E2E-database suite passes (22/23; the signup-notice test needs a fresh Supabase email-send quota) and Resend is wired into the Foundation-alert workflow.

## Phase 5: Scale & Enterprise (Future)
- [ ] Implement Multi-Model AI (Anthropic, Gemini).
- [ ] Self-hosted Enterprise deployment (Docker + AWS) — no Dockerfile exists yet; currently Vercel-only.
- [ ] GitLab / Bitbucket Connectors.
- [ ] Custom Webhook Actions (e.g., "Auto-create Jira ticket on high Deviation") + app-level rate limiting.