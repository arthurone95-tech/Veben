# UI/UX Documentation — Veben

## 1. Design Philosophy
- **Architectural & Clean:** Minimalist, high-information density. User feels like they are looking at a "Source of Truth" dashboard.
- **Color Palette:** Dark mode first (optimized for long coding sessions), with a clean light mode fallback.
  - Primary: Deep Navy/Indigo.
  - Accent: Amber/Gold for "Deviation" alerts.
  - Success: Emerald for "On-Track".
  - Danger: Rose for "Foundation Breach".

## 2. Navigation Structure (Main Sidebar)

The sidebar is two scopes, and a scope only appears when you are inside it.

**Overview page** (`/overview`) — four elements, in this order:
1.  **Projects card** — count, last capture, links to the project list. It leads, because everything else on the page is a statement *about* projects.
2.  **Blueprints** — the locked count, with `N locked · M not locked` underneath. **Not a link**: no page filters by Blueprint state.
3.  **Open Foundation breaches** — the count. **Not a link**: no page filters by breach count.
4.  **Worst current drift** — the worst band, the project it came from, linking to *that project's* Drift. A link here because a single project owns the figure; the page's own project switcher reaches anywhere else from there.

A figure with no honest destination reports and stops. A link that lands on an unfiltered list makes the number look like a filter it is not.

**Workspace group**:
1.  **Overview** (`/overview`) — the workspace landing page: four workspace-wide totals and one **Projects** card carrying the count, how many Blueprints are locked, and the last capture. Every tile and the card link to the project list.
2.  **Projects** (`/projects`) — **nested under Overview, and shown only once the user is inside the projects area.** Overview is where Projects is reached from, so the row sits beneath it rather than beside it, and the Overview card is the way in. On `/projects` and on every project page it stays marked, because the whole project tree hangs off it.

Overview does **not** list individual projects. That list is the Projects page's job; rendering it in both places made the landing page and the directory two versions of the same table.

**Project group** — present only on `/projects/<projectId>/…`. The project id comes from the URL, so the group always names the project you are actually in:
1.  **Overview** (`/projects/<projectId>`) — that project's headline state.
2.  **Blueprint**
3.  **Drift**
4.  **Foundation Violations** (`/projects/<projectId>/drift/foundation-violations`) — **contextual**: shown only while you are on it, because Drift already carries a "View all violations" card that links here. A permanent row would advertise a destination you were already one click from, and would compete with its parent section for the same attention.
5.  **As-Built**
6.  **Inspect**
7.  **History**

The workspace row and the project row are both called **Overview**, and that is deliberate: the group label above them ("Workspace" vs "Project") is what separates them. The item does not repeat the word "Project" as well, because a row named "Project Overview" sitting in a group called "Project" read as the same page as the workspace "Overview".

**Opening a project:** on the Projects page the **entire row** is the link — hover shows a pointer, and the project name is a real anchor so the row stays keyboard reachable. There is no "Open project" button: the obvious click on the row used to do nothing, which made leaving the page you were reading take deliberate aiming. The repository editor inside a row is a separate control and does not trigger the row.

**Sidebar width** is `clamp(12rem, 22vw, 16rem)`: the full 16rem wherever there is room for it, narrowing only on a genuinely narrow window, with a 12rem floor below which labels truncate. The mobile sheet is `min(18rem, 80vw)` — a drawer may cover most of a phone, but not most of a narrow desktop window.

**Connections group** — always present: **Connections** (Manage GitHub, Vercel, Sentry integrations, per workspace).

Below, separated by a divider (Phase 4):
1.  **Upgrade to Pro** — opens the Pricing page, which starts the Stripe Checkout (Free) or billing portal (Pro) flow.
2.  **Settings** — account and workspace preferences.
3.  **Help / Support** — opens the public documentation site, which also hosts the support links.

The sidebar footer keeps the user/account section visually separated from Workspace navigation: the account menu (trigger = avatar + signed-in email) offers **Account** (→ Settings) and **Sign out**.

The **workspace switcher** (top of the sidebar, above all groups) is the scope control. It writes `?ws=<id>` to the URL, and every workspace-level page (`/overview`, `/projects`, `/connections`, `/settings`) validates that id against the workspaces the signed-in user owns before reading any data. A `?ws=` naming someone else's workspace is ignored rather than trusted.

**Active state:** every sidebar item highlights the route the user is on (accent background). A nested sub-page that keeps its parent highlighted (`/as-built/snapshots` highlights **As-Built**) does so only while the parent's own content is on screen; a contextual sub-page takes the highlight instead of its parent (`drift/foundation-violations` highlights **Foundation Violations** and not **Drift**), because two lit rows at once reads as two sections being current. Any `/docs/…` page highlights **Help / Support**, and `/billing` or `/pricing` highlights **Upgrade to Pro**.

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