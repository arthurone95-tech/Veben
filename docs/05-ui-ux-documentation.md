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

## 3. Critical User Flows

### Flow 1: Setting the True North
- User creates a project.
- User writes the Blueprint in a rich Markdown editor.
- User clicks "Lock Blueprint" -> Version 1 is saved, and the timer for Deviation starts.

### Flow 2: Connecting the Stack
- User navigates to "Connections".
- Clicks "Connect GitHub" -> OAuth popup.
- Clicks "Connect Vercel" -> OAuth popup.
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