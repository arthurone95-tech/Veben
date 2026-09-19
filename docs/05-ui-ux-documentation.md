# UI/UX Documentation — Veben

## 1. Design Philosophy
- **Architectural & Clean:** Minimalist, high-information density. User feels like they are looking at a "Source of Truth" dashboard.
- **Color Palette:** Dark mode first (optimized for long coding sessions), with a clean light mode fallback.
  - Primary: Deep Navy/Indigo.
  - Accent: Amber/Gold for "Deviation" alerts.
  - Success: Emerald for "On-Track".
  - Danger: Rose for "Foundation Breach".

## 2. Navigation Structure (Main Sidebar)
1.  **Projects** (List view of all workspaces).
2.  **Current Blueprint** (The active intent editor).
3.  **Drift Dashboard** (The main Deviation chart and Trends).
4.  **As-Built Inspector** (Live system status).
5.  **Connections** (Manage GitHub, Vercel, Sentry integrations).
6.  **History** (Immutable Revision and Inspection log).

Below the Workspace group, separated by a divider (Phase 4):
1.  **Upgrade to Pro** — opens the Pricing page, which starts the Stripe Checkout (Free) or billing portal (Pro) flow.
2.  **Settings** — minimal Phase 4 destination; account/workspace preferences land in a later phase.
3.  **Help / Support** — opens the public documentation site, which also hosts the support links.

The sidebar footer keeps the user/account section visually separated from Workspace navigation: the account menu (trigger = avatar + signed-in email) offers **Account** (→ Settings) and **Sign out**.

**Active state:** every sidebar item highlights the route the user is on (accent background). Matching covers nested sub-pages too — `/drift/inspect` highlights **Drift**, `/blueprint/diff` highlights **Blueprint**, any `/docs/…` page highlights **Help / Support**, and `/billing` or `/pricing` highlights **Upgrade to Pro**.

### Sub-page navigation
Detail pages are reached with compact breadcrumbs instead of "Back to <page>" buttons:
- **Revision Diff** — `Blueprint / Revision Diff`, where "Blueprint" links back to the project's Blueprint.
- **Inspect** — `Drift / Inspect`, where "Drift" links back to the project's Drift dashboard.

The current crumb is plain foreground text; parent crumbs are muted links.

### Public documentation exit
The docs header is kept minimal: a quiet back control (`ChevronLeft`, aria-label "Go back") returns the reader to the exact page they were on before entering the docs. The app shell's **Help / Support** link carries the originating route (`/docs?from=<current path>`), so the back control restores Drift, As-Built, Connections, Settings, etc. When no `from` target exists (for example, the docs were opened from the marketing site), it falls back to the previous browser history entry, then to the signed-in dashboard (`/projects`) or the Veben home (`/`) when opened directly with no navigation history.

## 3. Critical User Flows

### Flow 1: Setting the True North
- User creates a project.
- User writes the Blueprint in a rich Markdown editor.
- User clicks "Lock Blueprint" -> Version 1 is saved, and the timer for Deviation starts.

### Flow 2: Connecting the Stack
- User navigates to "Connections".
- Clicks "Connect GitHub" -> OAuth popup.
- Clicks "Connect Vercel" / "Connect Sentry" -> token dialog ("Test connection"), then webhook guide.
- System tests connections and fetches initial state.

### Flow 3: Inspecting a Drift
1. User sees a red "12% Deviation" badge on the dashboard.
2. Clicks the badge.
3. View splits into two panes:
   - Left: "Original Blueprint" text.
   - Right: "Recent Commits" with highlighted semantic mismatches.
4. Clicks a specific commit -> Clicks "Inspect".
5. UI slides into a graph view showing: *Prompt -> Agent Reasoning -> Code Change -> Runtime Error*.

## 4. Component Principles
- **Loading States:** Skeleton screens for every data fetch (pulling from GitHub/Sentry).
- **Error Boundaries:** Graceful fallbacks if an external API is down. Display "Unavailable - API rate limit exceeded."