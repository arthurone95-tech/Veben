# Phase 2 Visual Design — APPROVED

Status: **Approved by product owner** (2026-09-08).
Scope: The Phase 2 (Inspection Engine) visual design, drawn from the approved Veben documentation (`docs/05-ui-ux-documentation.md`, `docs/02-specification-features.md`, `docs/13-phase-1-visual-design.md`, `docs/12-roadmap-project-plan.md`, `docs/07-api-documentation.md`, `docs/08-security-documentation.md`, `docs/06-database-documentation.md`) and the Phase 2 approval decisions below.

## 0. Approved Design-Brief Decisions (Phase 2)

1. **Background execution:** Native Next.js route handlers + Vercel Cron + an in-database `webhook_events` ledger. Inngest is deferred and NOT included in Phase 2.
2. **Vercel & Sentry connections:** Token-based connection (paste provider API token + org/project selector), tokens encrypted at rest exactly like GitHub tokens (docs/08 §3). No provider OAuth apps in Phase 2.
3. **Causal trace taxonomy (modified):** The trace chain is labeled **Intent → Reason/Evidence → Code → Deployment → Runtime Error**. The commit message is the *Reason/Evidence* (the stated reason for the change), NOT the "exact prompt." When no actual prompt/reasoning evidence exists, the corresponding node is explicitly labeled **"No prompt evidence captured"** — never implied as a prompt. Optional manual attachment of the actual prompt/reasoning snippet is provided per inspection.
4. **Inspect triggers:** From Drift (commit rows and the deviation hero) and from As-Built (error groups / releases).
5. **Schema additions approved:** `commits`, `deployments`, `error_groups`, `webhook_events`; `inspections` extended (projectId, commitSha, source, resolution fields); `connector_credentials.config` jsonb added.

## 1. Non-Negotiable Constraints (from approved docs; not changeable during implementation)

- Full Phase 1 design system (docs/13 §2): dark-first, semantic color map, Geist type, density, radius. No new color tokens; no new UI dependencies.
- Connector access is read-only as used. We store metadata only — never full code files (docs/08 §5); patch excerpts are truncated and capped.
- Skeleton loading states for every data fetch; error copy "Unavailable - API rate limit exceeded." (docs/13 §1, docs/05 §4).
- App-layer authorization enforced in every server action; webhook routes are public but require provider signature verification before processing (docs/07 §2, docs/08 §4).
- "Lock Blueprint" remains the True North action; the Deviation algorithm is NOT modified in Phase 2.

## 2. Design System Deltas (Phase 2)

### 2.1 Causal trace node taxonomy

| # | Node | Label | Content | Color / icon |
|---|---|---|---|---|
| 1 | Intent | **Intent** | Semantically matched Blueprint line + version | Indigo (brand) |
| 2 | Reason/Evidence | **Reason/Evidence** | Commit message, author, sha, timestamp. If a prompt/reasoning snippet was attached, show it; otherwise show badge **"No prompt evidence captured"** | Amber (muted, honest) |
| 3 | Code | **Code** | Changed files + truncated patch excerpt (mono) | Neutral (foreground/mono) |
| 4 | Deployment | **Deployment** | Vercel prod deployment state, env, url, deployed at | Emerald when READY, Rose when ERROR |
| 5 | Runtime Error | **Runtime Error** | Sentry groups matched to the release/commit, count, level, permalink | Rose (destructive) |

Nodes collapse/expand individually. The trace renders as a vertical pipeline with connector line and numbered nodes; minimal motion only (collapse + dialog transitions — polish is Phase 4).

### 2.2 New components (from the existing inventory + small additions)

TraceDialog, TraceNode, PipelineLine, SnapshotRow, ErrorGroupRow, DeploymentStatePill, InspectActionButton (size-8 outline icon with `aria-label`/`title`, matches Projects action pattern), ConnectionDialog (token + org/project + "Test connection"), WebhookGuide (copyable endpoint + secret + step list).

## 3. Screens & Layouts

### 3.1 App shell / nav

Sidebar order becomes: **Projects · Blueprint · Drift · As-Built · Connections** (As-Built moves up from "Soon", icon `BoxesIcon`). History stays disabled "Soon". Everything else in the shell is unchanged.

### 3.2 As-Built (`/as-built`)

A real page under the app shell, mirroring Drift's anatomy: workspace switcher + project picker (reuse `ProjectPicker` + `usePersistedProject`), page title, skeletons on fetch, empty states.

```
┌ Card: Live Production ────────────────────────────────────────────────┐
│ [● READY]  prod · sha 7f3a1c2 · deployed 2h ago · https://veben.app   │
│ Blueprint v2 reference · [✓ On track 18%] or [▲ Minor] or [● Major]   │
└───────────────────────────────────────────────────────────────────────┘
┌ Card: As-Built snapshots ───────────────┐  ┌ Card: Runtime errors ─────┐
│ ● READY  7f3a1c2  2h ago   18%   deploy  │  │ ● major  ErrorGroup 231  │
│ ● ERROR  a91be04  5h ago   61%   deploy  │  │   rel a91be04  [Inspect] │
│   manual a91be04  Mon     61%            │  │ ▲ minor  Slow query 12   │
│ …                                        │  │   rel b0c1d2e  [Inspect] │
└──────────────────────────────────────────┘  └──────────────────────────┘
```

Layout: `grid gap-4 lg:grid-cols-3` with Live Production full-width, then snapshots (2 cols) + errors (1 col) on `lg`. Rows:
- **SnapshotRow:** state dot (READY=emerald, ERROR=rose, QUEUED/BUILDING=amber, manual=indigo), short sha (mono), verb ("deploy"/"manual"), relative time, deviation % at capture, band pill.
- **ErrorGroupRow:** level badge, title, event count, release sha, first/last seen; trailing Inspect icon-button when unresolved.
- Empty states: "No deployment yet", "Connect GitHub for commits", "No errors in the selected release".

### 3.3 Inspect dialog (Causal Trace)

Full-screen Dialog from Drift or As-Built. Vertical trace, numbered nodes per §2.1:

```
┌ Inspect — a91be04 ────────────────────────────────────────────────────┐
│ ① Intent     Blueprint v2 · "…handle bursts of cache-invalidating     │
│              writes without degrading p95 latency…"  matched 42%      │
│ ② Reason/    a91be04 — "optimize cache invalidation" · author · 5h ago│
│    Evidence  [No prompt evidence captured]  [+ attach reasoning]      │
│ ③ Code       src/cache.ts (+128/−14) · excerpt (mono, truncated, 1KB) │
│ ④ Deployment Vercel prod READY · 5h ago · release a91be04             │
│ ⑤ Runtime    ● major 231 events "ETIMEDOUT miss_purge" rel a91be04    │
│              → open in Sentry                                          │
│ ──────────────────────────────────────────────                         │
│ [Mark inspected]   Note: …   Status: ● unresolved , toggles resolved  │
└───────────────────────────────────────────────────────────────────────┘
```

- Attach reasoning: small dialog (textarea) stored per inspection; when filled, node ② shows the snippet and drops the "no evidence" badge.
- Rightmost footer: resolution controls (Mark as inspected + optional note + timestamp; the row also sets `inspections.resolved`).

### 3.4 Drift additions

- Each commit row gains an **Inspect** icon-button when its alignment is not `aligned` (mindot + emergency minor/major). Matches Projects icon-action styling.
- Deviation hero: when `thresholdExceeded`, primary **"Inspect"** action appears beside the existing "Sync now".
- Empty/loading states unchanged.

### 3.5 Connections updates

- Vercel and Sentry cards lose the `opacity-60` placeholder treatment.
- **Disconnected:** "Connect Vercel"/"Connect Sentry" → **ConnectionDialog** (token field, org/project/team selection input, optional project slug autosuggest, "Test connection" → success/error banner), then **WebhookGuide** step list (copy webhook URL, add signing secret, where to register: GitHub repo Settings → Webhooks; Vercel project → Webhooks; Sentry → Internal Integration).
- **Connected:** mirrors the GitHub card — status pill, entity (team/project/org), health (ok/unavailable), Sync now, Revoke with confirm dialog. "Unavailable - API rate limit exceeded." banner on failed health.

## 4. Component inventory (Phase 2 builds these)

Existing: Button, Badge, Card, Dialog, Input, Label, Textarea, Select, Skeleton, Table, EmptyState, StatusBanner, DeviationBadge, ProjectPicker, WorkspaceSwitcherInline, Avatar, DropdownMenu. New: TraceDialog, TraceNode, PipelineLine, SnapshotRow, ErrorGroupRow, DeploymentStatePill, InspectActionButton, ConnectionDialog, WebhookGuide. Icons: lucide-react (BoxesIcon, GitCommitIcon, RocketIcon, BugIcon, FileCode2Icon, BrainIcon, CrosshairIcon, etc.). Charts unchanged (Recharts only in Drift).

## 5. Out of Scope (Phase 3+ — do not design/build)

Foundation rules engine, NVIDIA revision automation, embeddings Deviation rework, PostHog, our-own Sentry, Playwright E2E, Stripe, Resend, member/RBAC, History nav, Inngest, provider OAuth integrations, general animations polish.

## 6. User Flows

1. **Inspect a high deviation:** Drift shows a Major deviation → user clicks Inspect on the commit (or the hero action) → trace dialog renders Intent → Reason/Evidence → Code → Deployment → Runtime Error.
2. **Inspect from As-Built:** user opens As-Built, clicks Inspect on an unresolved error group → trace rooted at that release/error.
3. **Attach reasoning:** user opens an inspection, clicks "+ attach reasoning", pastes the actual prompt/snippet → node ② updates; label "No prompt evidence captured" disappears.
4. **Capture As-Built:** push webhook arrives → snapshot recorded → Drift updated. Cron/on-demand "Capture now" → same pipeline.
5. **Connect Vercel/Sentry:** Connections → dialog → token + entity → test → connected card; webhook guide provided.

## 7. Implementation Notes Recorded at Approval

- The Phase 2 migration (commits, deployments, error_groups, webhook_events; inspections extended; connector_credentials.config) is prepared but NOT applied or committed. Applying requires an explicit "implement" instruction.
- `inspections.deviation_id` becomes nullable to support inspection from As-Built error triggers where no deviation record exists (table has no rows; safe alter).
- Commit messages are reason/evidence, never presented as "the exact prompt."
- Runtime-error ↔ release linkage uses Sentry release = commit SHA (full or short SHA normalization).
- Patch excerpts capped (~1 KiB per file) and stored only inside `inspections.trace_graph`; `commits.changed_files` stores file paths only.