# Phase 3 Visual Design & Design Brief

Status: **Ready for product-owner approval** (2026-09-08).
Scope: The Phase 3 (Intelligence & Refinement) visual/UX design and implementation decisions, drawn from the approved Veben documentation (`docs/12-roadmap-project-plan.md`, `docs/13-phase-1-visual-design.md`, `docs/15-phase-2-visual-design.md`, `docs/05-ui-ux-documentation.md`, `docs/02-specification-features.md`, `docs/08-security-documentation.md`), the completed Phase 1/2 implementation, and the eight approved Phase 3 decisions.

Design basis: this brief is a delta over the approved Phase 1/2 design system. Nothing here relocates, renames, or restyles existing working screens; it only specifies the new Phase 3 surfaces and where they mount onto existing ones.

## 0. Approved Decisions Locked for Phase 3

1. **Embeddings Deviation rework:** in scope, opt-in/env-gated, lexical fallback retained, never silently changes production scoring when embeddings are unavailable.
2. **OpenAI Revision suggestions:** on-demand only; user clicks "Suggest revision"; proposed content + reason generated; human reviews; "Apply" prefills the existing Create Revision flow; no persisted `revision_suggestions` table; never auto-rewrites or locks the Blueprint.
3. **Foundation matching:** evaluated against commit messages AND changed-file paths; violations are independent of Deviation scoring; never block capture/sync/webhook processing.
4. **PostHog:** PostHog Cloud; privacy-conscious instrumentation; never sends source code, secrets, credentials, raw prompts, reasoning, or sensitive project contents.
5. **Own Sentry:** implement in Phase 3; separate from the Sentry connector (which reads external Sentry data); credentials supplied at implementation time.
6. **Playwright/E2E:** dedicated Supabase test project; designed seeding/reset strategy; no dependence on production data.
7. **Embeddings storage:** prefer Supabase/Postgres `pgvector`; verify pgvector support in the current Supabase DB before writing the migration; do not silently substitute JSON/float arrays unless pgvector cannot be used.
8. **OpenAI SDK:** plain `openai` SDK; no additional AI abstraction without a documented reason.

## 1. Non-Negotiable Constraints (unchanged from docs/13, docs/15)

- Full Phase 1/2 design system: dark-first, semantic color map, Geist type, existing density/radius. **No new color tokens, no new UI dependencies, no new design tokens.**
- Skeleton loading states for every data fetch; error copy "Unavailable - API rate limit exceeded." where provider-dependent (docs/13 §1, docs/05 §4).
- App-layer authorization enforced in every new server action. Webhooks unchanged (public + signature verification).
- The Deviation algorithm is not touched until the embeddings milestone, and then only when enabled; bands/thresholds (`config/constants.ts`) are unchanged.
- History stays **Soon** (Phase 4). No sidebar changes.

## 2. Foundation Rules

### 2.1 Location
A **Foundation rules** card on the Blueprint page, below the Revision Log. It reuses the existing Card anatomy (`CardHeader` + title + description + `CardContent`). Header shows a `ShieldAlertIcon`, the title "Foundation rules", and a muted description "Non-negotiable constraints. Violations alert immediately, independent of the deviation score."

### 2.2 Interactions
- **Add:** inline form at the top of the card — an `Input` ("e.g. API keys must never be committed") + a primary-small `Button` (PlusIcon, "Add rule"). Disabled while empty. On save: row appears with a success `StatusBanner`; server failure renders an error banner.
- **Toggle active/inactive:** per-row small toggle (checkbox-styled `Button`/`Switch` pattern already used elsewhere in the app) with `aria-label` "Toggle rule active". Inactive rules are visually muted (`text-muted-foreground`, the toggle off) but remain listed; they are not evaluated.
- **Delete:** per-row trash `Button` (`size="icon-sm"` ghost, `aria-label` "Delete rule") that opens a `ConfirmDialog` (existing Dialog + destructive confirm). Deletes the rule and its linked open violations are closed (status `superseded`).

### 2.3 Active/inactive state
- Row = rule text (primary) + state `Badge`: "Active" (default badge) or "Paused" (secondary badge). No invented color meaning.
- Active rows evaluated; paused rows skipped by the engine.

### 2.4 Violation presentation
- Violations render on **Drift** (primary home, §5.1) and as a compact banner on **As-Built** (§5.2). The Blueprint card itself only carries a count `Badge` ("3") in its header when open violations exist, linking to `/drift?project=…` so users see the detail there.

### 2.5 Foundation vs Deviation visual distinction
- Foundation = **rose/destructive** (`ShieldAlertIcon`, `StatusBanner` tone error, destructive dot) + explicit label "Foundation violation".
- Deviation = amber `--color-deviation` pills + percentage.
- They are always separate cards/rows; the Foundation card states "independent of the deviation score" so the two are never conflated.

### 2.6 Empty / loading / error states
- **Empty:** `EmptyState` (ShieldAlertIcon) "No Foundation rules yet — add non-negotiable constraints to be alerted when a commit breaks them."
- **Loading:** Skeleton rows (matching other cards).
- **Error:** error `StatusBanner` with the provider error copy; never a raw error leak.

## 3. Revision Suggestions (Drift)

### 3.1 Placement
On the Deviation Score hero card (Drift), below the existing "Sync now" and Inspect actions, and **only** when `thresholdExceeded` is true and a Blueprint exists. A full-width secondary `Button`: SparklesIcon + "Suggest revision".

### 3.2 Loading state
While generating: button shows `Loader2Icon` spin + "Generating…" and is disabled; the primary actions stay available. Generation is non-blocking for the rest of the page.

### 3.3 Suggestion dialog
Reuses the existing Dialog. Content:
- Title "Suggested revision" + description "Generated from the current Blueprint and recent commits. You decide whether to apply it."
- **Proposed Blueprint** preview block: bordered, `whitespace-pre-wrap` markdown-rendered text (existing `react-markdown` + `rehype-sanitize`).
- **Proposed reason** block: bordered plain-text block, labeled "Proposed reason".
- Footer: `[Apply to Blueprint]` (primary) and `[Cancel]` (ghost).

### 3.4 Apply / Cancel
- **Cancel** closes the dialog; nothing is written.
- **Apply** stages the content + reason via `sessionStorage` keyed per project (`veben:bprevision:<projectId>`) and navigates to `/blueprint?project=<id>`. The Blueprint editor prefills with the proposed content and the Reason input prefills with the proposed reason; a muted banner reads "Suggested revision loaded — review, then Lock Blueprint to apply." Locking still runs through the existing `lockBlueprintAction` (human-confirmed reason, revision logged). **Never** an automatic lock.
- If the user navigates away without locking, staged content is dropped on next visit (staged state is read-once).

### 3.5 Failure / unavailable state
- OpenAI not configured or request failed: within the dialog, an error `StatusBanner` "Revision suggestions are unavailable right now" (no raw API detail). The action remains visible so unavailability is transparent.

### 3.6 Explicit human approval
Emphasized in copy and behavior: generation is opt-in, output is previewed, and only a deliberate "Lock Blueprint" records a Revision.

## 4. Embeddings Deviation (user-visible behavior)

- The user continues to see the existing Deviation Score %, band pill, and Trend chart. **No new UI terminology.**
- When embeddings are enabled and available, scoring is silent — same surface, same semantics, improved measure.
- When embeddings are unavailable (key missing, API failure, or feature off), the engine falls back to the current lexical algorithm and the Deviation card shows a single muted caption: "Comparisons use basic lexical fallback." This is the only transparency affordance; it disappears when embeddings are active.
- Band thresholds are unchanged in both modes. No new badge, no new label, no legend.

## 5. Foundation Violations (presentation)

### 5.1 Drift — primary home
A full-width **Foundation alerts** card rendered above the hero grid whenever there are open violations (rose accent: header icon `ShieldAlertIcon`, destructive dot on the card edge). Rows (reuse list-row pattern):
- rule text, matched commit short sha (mono), commit message, matched file path when a path matched, relative time.
- trailing Inspect icon-button (existing `TraceLauncher` with `commitSha`), opening the causal trace for that commit — the trace's Reason/Evidence node carries the commit evidence.
- Empty text if all current commits satisfy rules is NOT shown (card only exists when there is something to report; absence is ordinary).
- A footnote: "Independent of the deviation score." Foundation alerts never alter the Deviation %.

### 5.2 As-Built
- When the latest snapshot's commit range contains open violations, a compact rose `StatusBanner` above the Live production card: "N Foundation breach(es) in the latest commit — see Drift." As-Built stays light; Drift is the detail home.

### 5.3 Relationship to Deviation
Foundation flags are recorded and displayed separately. They never modify `deviations.score`, `thresholdExceeded`, band, or the Trend.

### 5.4 Inspect integration
Only where meaningful: violation rows link into the existing trace for the matching commit. No new trace node types; no change to the causal taxonomy.

## 6. PostHog (UX implications)

- No user-facing UI. Analytics are passive: page views on the dashboard pages and discrete product events (project created, blueprint locked, sync, capture, inspect, resolution, revision, connector connect/revoke).
- Privacy-conscious instrumentation: identity = a hashed user id, never email beyond what auth already holds; **no source code, secrets, credentials, raw prompts, reasoning snippets, Blueprint content, file paths, or project names in events.** If a segment can't be guaranteed clean, it is not instrumented.
- No settings/consent UI is introduced (no new bureaucratic patterns); the existing logout path remains the user's control.

## 7. Own Sentry (UX implications)

- No visible UX change. Behavior: unhandled client/server errors, server actions, and route handlers report to Veben's own Sentry project; existing `app/error.tsx` fallback remains the user-facing surface.
- This is **not** the Sentry connector; the connector (reading external error groups into As-Built) is untouched.

## 8. Playwright / E2E — Critical User Journeys

A dedicated Supabase **test project** with a deterministic seed (fixed workspace/project/user UUIDs) and a reset script re-run before each suite; provider APIs are mocked at the network layer (Playwright route interception) so E2E never touches production or real provider data.

Required journeys:
1. **Auth:** sign up/log in, sign out, protected-route redirect to `/login`.
2. **Workspace/Project:** create workspace, create project, switch workspace/project (URL retains `ws=` + `project=`).
3. **Blueprint:** first lock creates v1 + "Initial Blueprint" revision; second lock requires a reason and records a revision; revision log renders.
4. **Drift empty:** no GitHub → correct "Connect GitHub" guidance; no misleading empty state when GitHub is connected but unsynced.
5. **Drift sync (mocked GitHub):** deviation score + single point trend; after a second sync an actual trend; commit rows with alignment indicators; Inspect dialog opens with all five nodes and correct "No prompt evidence captured" semantics.
6. **As-Built:** no capture → empty states; capture failure path (provider missing) fails cleanly with no snapshot; capture success (mocked providers) → snapshot rows + deviation pill + partial-capture banner when an enrichment is unavailable.
7. **Foundation:** add/activate/pause/delete a rule; after a violating commit is synced, the Drift alert card appears and the Inspect link from a violation opens the trace.
8. **Revision suggestion (mocked OpenAI):** Suggest revision → dialog renders; Cancel closes; Apply navigates to Blueprint prefilled and the staged draft is dropped after use.
9. **Accessibility spot checks:** dialogs close on Escape and focus is managed; icon-buttons have aria-labels; all checks run in desktop and a mobile viewport.

## 9. Navigation / Layout

- Sidebar and layout unchanged: Projects · Blueprint · Drift · As-Built · Connections; History remains **Soon**.
- Drift adds the Foundation alerts card (only when violations exist) and the hero's secondary "Suggest revision" action.
- Blueprint adds the Foundation rules card.
- As-Built adds the compact violation banner (only when relevant).

## 10. Design-System Constraints

- Reuse existing primitives only (Button, Badge, Card, Dialog, Input, Label, Textarea, Select, Skeleton, Table, EmptyState, StatusBanner, DeviationBadge, TraceLauncher, ProjectPicker).
- New icons are only from lucide-react, already installed (ShieldAlertIcon, SparklesIcon, PlusIcon, Trash2Icon, Loader2Icon, CrosshairIcon).
- No new color tokens, radii, density, typography, or animation libraries. Foundation rose = existing `--destructive`; alerts use existing `--deviation`/`--on-track`/`--destructive` semantics only.

## 11. Accessibility & Responsiveness

- **Keyboard:** all dialogs trap focus and close on Escape (existing Dialog behavior); every icon-button carries `aria-label`/`title`; toggles are keyboard-focusable and operate with Space/Enter; the Suggest/Action buttons are reachable in tab order.
- **Loading:** skeleton states on all fetches; in-flight actions disable their button and render `Loader2Icon`; `aria-busy` where a container is replaced.
- **Reduced motion:** no new motion; any transition uses the existing token scale.
- **Responsive:** every new/edited surface stacks full-width below `lg`; rule/violation rows wrap instead of truncating on small screens; dialogs size to the mobile viewport; the suggestion preview remains scrollable rather than tall.

## 12. Backend / Data Boundaries (for design traceability)

- Foundation: `foundation_violations` table (migration `0003`) + evaluation hooked into capture/sync/webhook processing — flag-only, never blocking.
- Embeddings: `pgvector` column strategy after verifying support; migration `0004`+ as needed; embedding cache to bound OpenAI cost.
- Revision suggestions: no new table; on-demand generation; staged prefill only.
- PostHog/Sentry: configuration + instrumentation only, no schema impact.
- Env (secrets, never committed): `OPENAI_API_KEY`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `SENTRY_DSN`, `SENTRY_AUTH_TOKEN`; `.env.example` placeholders updated at implementation.

## 13. Implementation Milestones (proposed order)

- **M1 Foundation engine:** migration `0003`, `lib/engine/foundation.ts`, `lib/actions/foundation.ts`, Blueprint rules card, Drift alerts card, As-Built banner, unit + component tests.
- **M2 PostHog:** provider init, page-view + event hooks, privacy review.
- **M3 Own Sentry:** `@sentry/nextjs` instrumentation + config; deliberate-error verification.
- **M4 OpenAI revision suggestions:** `lib/ai/revisions.ts`, Drift action + dialog + Blueprint prefill, tests (unit + component + mocked E2E).
- **M5 Embeddings Deviation v2:** pgvector verification gate → migration, `lib/ai/deviation.ts` v2 + fallback + cache, test recalibration, env-gated.
- **M6 Playwright + CI:** config, seed/reset scripts, journeys above, `.github/workflows/ci.yml`.
- **M7 Full validation:** 83+ existing tests, lint, type-check, build, browser QA harness, docs/14 entries, commit (when explicitly authorized).

Each milestone lands green independently; the Deviation algorithm changes (M5), the only product-visible scoring change, is deliberately last.

## 14. Open Questions (genuine, non-blocking)

1. **Icon disposition** (from the pre-design investigation): the three deleted icons (`ficon-light.png`, `icon-lightv.png`, `vicon-dark.png`) are unreferenced; `ficon-light.png` is a downscaled duplicate of the in-use `icon-light.png`. Recommend leaving them deleted and committing the removal. Confirm.
2. **pgvector availability** in the Supabase project is an implementation gate for M5 (decision 7 already covers the required behavior).
3. OpenAI/PostHog/Sentry API keys and the Sentry project are **user-supplied at their milestones** (secrets entered by the user, never pasted into the conversation).
4. E2E test Supabase project access must be provided at M6 (credentials handled directly by the user).