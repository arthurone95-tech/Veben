# Project Plan / Roadmap — Veben

## Phase 0: Foundation (Weeks 1-2)
- [x] Define core terminology (Blueprint, Deviation, etc.).
- [ ] Setup monorepo structure (or simple root).
- [ ] Configure Next.js 15, Tailwind, shadcn/ui.
- [ ] Setup Supabase project, Drizzle ORM, and initial migrations.
- [ ] Setup GitHub repo + GitHub Actions (CI).
- [ ] Environment config (dev/staging/prod).

## Phase 1: The Connective Tissue (Weeks 3-4)
- [ ] Build Supabase Auth (Login, Signup, GitHub OAuth for login).
- [ ] Build Workspace/Project creation flow (UI + DB).
- [ ] Build **GitHub Connector** (OAuth for API access, fetch commits/pulls).
- [ ] Build the **Blueprint Editor** (Markdown + Lock/Unlock functionality).
- [ ] Implement basic `Deviation` calculation (Semantic search comparison between Blueprint text and commit messages).

**Deliverable:** User can connect GitHub, write a Blueprint, and see a "Deviation Score" on a dashboard.

## Phase 2: The Inspection Engine (Weeks 5-6)
- [ ] Setup **Inngest** for background webhook handling.
- [ ] Implement GitHub Webhook receiver (triggers Inngest on push).
- [ ] Build **Vercel Connector** (fetch latest deployment status).
- [ ] Build **Sentry Connector** (fetch recent errors).
- [ ] Implement the **As-Built** snapshot creation (cron + on-demand).
- [ ] Build the **Inspect** UI: The "Causal Trace" modal showing Prompt -> Code -> Error.

**Deliverable:** User can click "Inspect" on a high Deviation and see the exact prompt that caused the bug.

## Phase 3: Intelligence & Refinement (Weeks 7-8)
- [ ] Integrate **OpenAI API** to auto-generate Revision suggestions when Deviation is high.
- [ ] Build the **Foundation** rules engine (alert on specific keyword violations).
- [ ] Add **PostHog** analytics to track user behavior.
- [ ] Add **Sentry** (our own) for error monitoring.
- [ ] Comprehensive E2E tests (Playwright) for critical paths.

**Deliverable:** AI-assisted detection and "auto-suggested Revisions".

## Phase 4: Beta & Commercialization (Weeks 9-12)
- [ ] UI polish (Animations, responsive, dark/light mode).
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