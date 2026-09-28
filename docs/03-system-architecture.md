# System Architecture Document — Veben

## 1. High-Level Overview
Veben is a **monolithic Next.js web application** structured with clear separation of concerns. It acts as a "Switchboard" between the user's frontend, external APIs, and the database. Provider access is proxied server-side; provider tokens never reach the browser.

## 2. Architecture Diagram (Textual)
```
┌─────────────────────────────────────────────────────┐
│                     Client Browser                  │
└─────────────────────────┬───────────────────────────┘
                          │ HTTPS
┌─────────────────────────▼───────────────────────────┐
│              Next.js Application (Vercel)           │
│  ┌─────────────────────┐  ┌──────────────────────┐  │
│  │  UI Components      │  │ Server Actions /     │  │
│  │  (React/Tailwind)   │  │ Route Handlers       │  │
│  └─────────────────────┘  │ (Business Logic)     │  │
│                            └─────────┬────────────┘  │
│  ┌─────────────────────────▼────────────┐           │
│  │     Connector Orchestrator           │           │
│  │  (lib/connectors, lib/engine)        │           │
│  └─────────┬──────────────┬─────────────┘           │
└────────────┼──────────────┼─────────────────────────┘
             │              │
┌───────────▼─────┐      ┌──▼──────────────────────┐
│  External APIs  │      │  PostgreSQL (Supabase)  │
│  (GitHub/Vercel/│      │  (Drizzle ORM; RLS +    │
│   Sentry/NVIDIA)│      │   in-app owner checks)  │
└─────────────────┘      └─────────────────────────┘
```
Scheduled/background work runs on Vercel Cron (`GET /api/cron`) and webhook route handlers; there is no separate worker/job system (Inngest is out of scope).

## 3. Data Flow (The Golden Path)
1. **Set Intent:** User writes and locks a Blueprint (plus optional Foundation rules). Stored in DB.
2. **Build:** User/Agent commits code to GitHub and deploys via Vercel.
3. **Trigger:** GitHub / Vercel / Sentry webhooks hit Veben (signatures verified, recorded in the `webhook_events` ledger); the daily Vercel Cron also captures for connected projects.
4. **Capture & Score:** The capture pipeline (`lib/engine/capture.ts`) fetches commits, deployments, and error groups through the connectors, computes a Deviation score (lexical, or embeddings-based when enabled) against the Blueprint, checks Foundation rules (deterministic-first, optional NVIDIA refinement — `lib/engine/foundation.ts`), and stores a snapshot as "As-Built".
5. **Alert:** If Deviation exceeds a threshold or a Foundation rule is violated, the dashboards reflect it on the next load/refetch (drift/history/anomaly cards) — no real-time push channel.
6. **Inspect:** User clicks "Inspect" on a deviation. The inspect engine builds a causal trace (Blueprint intent → commit evidence → reason → deployment → runtime error); prompt/AI reasoning is shown only when manually attached, otherwise "No prompt evidence captured".

## 4. Connector Architecture (Normalization Layer)
Every connector (`lib/connectors/<provider>/index.ts`) implements a common contract (`lib/connectors/types.ts`):
- `authenticate(config)` (OAuth for GitHub; token probing for Vercel/Sentry)
- `fetchData(params)`
- `normalize(rawData)` -> outputs a standard Zod-validated shape (`lib/connectors/schemas.ts`)

This ensures core logic never depends on which provider produced the data, so additional providers (e.g. GitLab/Bitbucket in a future phase) can be added without touching the engine.