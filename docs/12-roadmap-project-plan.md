# Project Plan / Roadmap — Veben

> Reconciled 2026-09-08 against the actual project state (git HEAD `20393c6`) and the approved phase documents. Completed-phase items reflect what was really built and validated; deferred items are marked and explained.

## Phase 0: Foundation (Weeks 1-2) — COMPLETED
- [x] Define core terminology (Blueprint, Deviation, etc.) — `docs/02`.
- [x] Setup monorepo structure (or simple root) — chosen: simple root app.
- [x] Configure Next.js 15, Tailwind, shadcn/ui — `next@15.5.25`, Tailwind 4, base-ui/shadcn components.
- [x] Setup Supabase project, Drizzle ORM, and initial migrations — `drizzle/0000`-`0002`.
- [ ] Setup GitHub repo + GitHub Actions (CI) — repo exists; **CI workflow not yet created** (planned with Phase 3 E2E).
- [x] Environment config (dev/staging/prod) — `.env.example`; envs managed in Vercel/Supabase (docs/09).

## Phase 1: The Connective Tissue (Weeks 3-4) — COMPLETED
- [x] Build Supabase Auth (Login, Signup, GitHub OAuth for login).
- [x] Build Workspace/Project creation flow (UI + DB).
- [x] Build **GitHub Connector** (OAuth for API access, fetch commits/pulls).
- [x] Build the **Blueprint Editor** (Markdown + Lock/Unlock + Revision log).
- [x] Implement basic `Deviation` calculation (lexical semantic comparison between Blueprint text and commit messages).

**Deliverable:** Met — user can connect GitHub, write a Blueprint, and see a "Deviation Score" on a dashboard. Two fix-rounds (UAT + audit) completed and browser-verified.

## Phase 2: The Inspection Engine (Weeks 5-6) — COMPLETED (HEAD `20393c6`)
- [x] Implement GitHub Webhook receiver (Next.js route handler + `webhook_events` ledger).
- [x] Build **Vercel Connector** (token-based; fetch latest deployment status).
- [x] Build **Sentry Connector** (token-based; fetch recent error groups).
- [x] Implement the **As-Built** snapshot creation (Vercel Cron `/api/cron` + on-demand "Capture now").
- [x] Build the **Inspect** UI: The "Causal Trace" dialog — Intent → Reason/Evidence → Code → Deployment → Runtime Error.
- [ ] ~~Setup **Inngest** for background webhook handling~~ — **SUPERSEDED by approved decision** (docs/15 §0.1): native Next.js route handlers + Vercel Cron + in-database `webhook_events` ledger. Inngest remains out of scope.

**Deliverable:** Met — user clicks "Inspect" on a high Deviation and sees the causal chain (commit evidence; explicit "No prompt evidence captured" when the original prompt is unavailable). Final audit round (#2/#5/#6/#7) completed and validated (83 tests, lint/type-check/build green, browser QA).

## Phase 3: Intelligence & Refinement (Weeks 7-8) — PLANNING (not started)
Scope per docs/12, docs/15 §5 (Phase 3+ items), and docs/04 §1 (stack: NVIDIA API + NVIDIA embeddings NIM, PostHog, Sentry, Playwright):
- [ ] Integrate **NVIDIA API** to auto-generate Revision suggestions when Deviation is high.
- [x] Embeddings-based **Deviation** rework (vector similarity; supersedes the Phase 1 lexical heuristic, documented in `docs/13 §5` as the embeddings pipeline; M5 — pgvector-cached, env-gated with lexical fallback).
- [ ] Build the **Foundation** rules engine (alert on specific keyword violations; `foundations` table already in schema).
- [ ] Add **PostHog** analytics to track user behavior.
- [ ] Add **Sentry** (our own) for error monitoring.
- [ ] Comprehensive E2E tests (Playwright) + the missing GitHub Actions CI workflow.

**Deliverable:** AI-assisted detection and "auto-suggested Revisions"; Foundation violation alerts bypassing standard Deviation metrics; error monitoring + product analytics; E2E coverage.

**Note (approved-decision boundary):** the AI Connector (pulling prompt history / tool-call reasoning from the development session — `docs/02` Module B) is NOT in the approved Phase 3 list and stays out of scope; prompt evidence remains manual ("Attach reasoning").

## Phase 4: Beta & Commercialization (Weeks 9-12)
- [ ] UI polish (Animations, responsive, dark/light mode).
- [ ] History nav (revisions + inspections log; currently "Soon" in the sidebar).
- [ ] Set up **Stripe** for subscriptions (Free Tier + Pro).
- [ ] Set up **Resend** for transactional emails (invites, alerts).
- [ ] Write Public User Documentation and API Documentation.
- [ ] Open Beta waitlist -> Invite 50 users.
- [ ] Collect feedback on Deviation Thresholds and UX.

## Phase 5: Scale & Enterprise (Future)
- [ ] Implement Multi-Model AI (Anthropic, Gemini).
- [ ] Self-hosted Enterprise deployment (Docker + AWS).
- [ ] GitLab / Bitbucket Connectors.
- [ ] Custom Webhook Actions (e.g., "Auto-create Jira ticket on high Deviation").