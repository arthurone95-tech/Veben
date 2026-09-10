# System Architecture Document — Veben

## 1. High-Level Overview
Veben is a **monolithic web application** (for V1) structured with a clear separation of concerns. It acts as a "Switchboard" between the user's frontend, external APIs, and the database.

## 2. Architecture Diagram (Textual)
┌─────────────────────────────────────────────────────┐
│ Client Browser (Web App) │
└───────────────────────┬─────────────────────────────┘
│ HTTPS
┌───────────────────────▼─────────────────────────────┐
│ Next.js Application (Vercel) │
│ ┌─────────────────┐ ┌──────────────────────────┐ │
│ │ UI Components │ │ Server Actions / Routes │ │
│ │ (React/Tailwind)│ │ (Business Logic Layer) │ │
│ └─────────────────┘ └────────────┬─────────────┘ │
│ │ │
│ ┌──────────────────────▼──────────────┐ │
│ │ Connector Orchestrator │ │
│ └──────┬────────────┬─────────────────┘ │
└─────────────────────┼────────────┼───────────────────┘
│ │
┌─────────────▼────┐ ┌────▼─────────────┐
│ External APIs │ │ Inngest (Jobs) │
│ (GitHub/Vercel/ │ │ (Async Workflows) │
│ Sentry/OpenAI) │ └───────────────────┘
└──────────────────┘ │
│
┌──────────────▼──────────────┐
│ PostgreSQL (Supabase) │
│ (Drizzle ORM + RLS) │
└─────────────────────────────┘

## 3. Data Flow (The Golden Path)
1. **Set Intent:** User writes a Blueprint. Stored in DB.
2. **Build:** User/Agent commits code to GitHub.
3. **Trigger:** GitHub webhook hits Veben.
4. **Async Processing:** Inngest job triggers:
   - Fetches latest commit via GitHub Connector.
   - Fetches latest deployment via Vercel Connector.
   - Fetches errors via Sentry Connector.
   - Calculates semantic Deviation (NVIDIA embeddings NIM comparison).
   - Stores snapshot as "As-Built".
5. **Alert:** If Deviation > threshold or Foundation violated, update dashboard in real-time (SSE/WebSockets fallback to polling).
6. **Inspect:** User clicks "Inspect" on a deviation. Engine triggers a reverse graph-walk (trace) to link the runtime error back to the original prompt hash.

## 4. Connector Architecture (Normalization Layer)
Every Connector implements a common interface:
- `authenticate(config)`
- `fetchData(params)`
- `normalize(rawData)` -> outputs a standard Zod-validated shape.

This ensures the core logic never knows if it came from GitHub or GitLab.