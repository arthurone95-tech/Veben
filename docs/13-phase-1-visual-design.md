# Phase 1 Visual Design — APPROVED

Status: **Approved by product owner** (Phase 1 visual design).
Scope: This document is the approved design reference for Phase 1 implementation. It is drawn strictly from the approved Veben documentation (`docs/05-ui-ux-documentation.md`, `docs/04-technical-documentation.md`, `docs/02-specification-features.md`, `docs/10-user-documentation.md`, `docs/07-api-documentation.md`, `docs/08-security-documentation.md`, `docs/12-roadmap-project-plan.md`) and the two approved design-brief decisions.

## 0. Approved Design-Brief Decisions (Phase 1)

1. **Authentication:** Email/Password + **GitHub OAuth** only. Google OAuth is skipped in Phase 1.
2. **Blueprint module width:** Full **Create Revision flow** is in Phase 1 — write a human reason, archive the previous version, and establish the new True North.

## 1. Non-Negotiable Constraints (from approved docs; not changeable during implementation)

- Dark mode first, with a clean light-mode fallback.
- Architectural, clean, minimalist, high-information density.
- Semantic colors: amber = Deviation, emerald = On-Track, rose = Foundation Breach / Major Drift.
- Connector access is read-only as used (GitHub classic OAuth scope `repo` — required to read private repo commits/PRs; `repo:read`/`pull_requests:read` are GitHub App PAT permission names, not OAuth scopes; the connector never performs write operations).
- "Lock Blueprint" is the True North action; Revision has a human-written reason.
- Skeleton loading states for every data fetch; error copy "Unavailable - API rate limit exceeded."
- Name stays swappable via `APP_NAME = "veben"` pattern.

## 2. Design System

### 2.1 Semantic color map (replaces scaffold neutral tokens)

| Role | Color | Token | Usage |
|---|---|---|---|
| Brand / Primary | Indigo #4F46E5 (oklch 0.51 0.22 276.5) | `--color-primary` | Primary buttons, active nav, links, focus ring |
| Brand hover | Indigo #4338CA | — | hover |
| Background (dark) | Deep navy #0B1220 | `--background` dark | Page canvas |
| Surface (dark) | Navy light #101A2E | `--card`, `--sidebar` dark | Cards, sidebar |
| Background (light) | Blue-grey #F6F7FB | `--background` light | Light fallback |
| Deviation | Amber #F59E0B | `--color-deviation` (new) | Score badge, deviation accent |
| On-track | Emerald #10B981 | `--color-on-track` (new) | On-Track, aligned state |
| Breach / Destructive | Rose #F43F5E | `--color-destructive` | Major drift, revoke |
| Text dark / muted | #E7EAF2 / #9AA3B5 | `--foreground` / `--muted-foreground` | |

New semantic tokens `--color-deviation`, `--color-on-track` (plus 10%-alpha soft variants) are exposed in `@theme inline`.

### 2.2 Typography

- Display (score hero): Geist Sans `text-3xl font-semibold tracking-tight`
- H1 page title: `text-2xl font-semibold tracking-tight`
- H2 section: `text-lg font-medium`
- Body: `text-sm` (dense) / `text-base` (auth)
- Mono (commit hashes/code): Geist Mono `text-xs`

### 2.3 Shape / density / spacing

- Radius: `--radius: 0.625rem` (cards), `--radius-lg` (modals), `rounded-full` (badges/pills).
- High density; cards `p-4`/`p-5`; sidebar fixed width 16rem; topbar 56px; container max-w 7xl.
- Existing Tailwind v4 spacing scale only.

### 2.4 Deviation status bands

| Band | Score | Color |
|---|---|---|
| On Track | < 20% | emerald |
| Minor Drift | 20 – 49% | amber |
| Major Drift | ≥ 50% | rose (`threshold_exceeded = true`) |

## 3. Screens

### 3.1 Sign In / Create Account (`/login`, `/signup`)
Centered card, brand mark (Veben icon + wordmark), no sidebar. Email/password fields, "Continue" primary button, "Continue with GitHub" outline button with GitHub mark, link toggling sign-in/create-account. Sibling row: dark/light toggle. States: submit loading, field errors, inline error banner. **No Google button.**

### 3.2 App shell + sidebar (protects all dashboard routes)
Persistent chrome: brand top, workspace switcher (Select), 6 nav items — **Projects, Blueprint, Drift** active in Phase 1; **As-Built, History** shown disabled ("Soon"); **Connections** active. User menu at bottom. Topbar with search (client-side filter) and theme toggle. Mobile: sidebar collapses into Sheet.

### 3.3 Projects (`/projects`)
Workspace switcher, project table (Name, Repository, Blueprint status incl. version, Drift badge, actions). "New Project" and "New Workspace" modals (project: name + optional repo URL; workspace: name). Empty state with CTA.

### 3.4 Current Blueprint (`/blueprint`)
Markdown editing surface with toolbar (B/I/H1/H2/list, Preview/Raw toggle), version badge and lock state header, "Lock Blueprint" primary action, "Edit" unlock. Immutable Revision Log list. **Create Revision modal:** reason textarea, [Archive & Set New True North] — archives current version to `revisions`, opens editor, next Lock persists v+1 with the reason.

### 3.5 Drift Dashboard (`/drift`)
Deviation Score hero card (0–100%, band pill, threshold caption), Trend area chart (Recharts, last 30 days of deviation history), Recent Commits list with semantic alignment indicator (no Inspect action — Phase 2). Empty states: no blueprint / no connection / no commits. Skeletons during fetch.

### 3.6 Connections (`/connections`)
GitHub card: not connected → "Connect GitHub" (OAuth popup); connected → status pill, account, health check, scope summary, "Sync now", "Revoke" (confirm). Vercel/Sentry cards shown disabled "Phase 2 / Soon". Error banner with exact rate-limit copy.

## 4. Component inventory (implementation builds these)

Button, Badge (brand/deviation/on-track/rose/muted), Card + CardHeader/Content/Footer, Input, Label, Textarea, Select, Dialog, DropdownMenu, Sidebar + Sheet, Table, AreaChart (Recharts), Skeleton, EmptyState, StatusBanner, CommitRow, Tooltip. Icons: lucide-react. No new dependencies beyond the approved stack.

## 5. Out of scope (Phase 2+ — do not design/build)
As-Built snapshots engine, Inspect trace UI, webhooks, Inngest, Vercel/Sentry connectors, Foundation rules, NVIDIA revision automation, member/RBAC management, animations polish.

## 6. Implementation notes recorded at approval

- GitHub OAuth for API access uses an app-owned OAuth client (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` per `docs/04`) via Veben OAuth callback routes; tokens encrypted at rest (AES-256-GCM) in `connector_credentials` per `docs/08`.
- RLS is enabled on all tables (`docs/06` §3) with ownership-based policies; app-layer authorization enforced in every server action (`docs/08` §2).
- Deviation in Phase 1 is "basic": deterministic semantic comparison between Blueprint text and commit messages (embeddings pipeline arrives in Phase 2).