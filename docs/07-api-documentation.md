# API Documentation — Veben

## 1. Public API (Next.js Route Handlers)
Base URL: `https://api.veben.app/v1` (or `/api/v1` within Next.js)

### Internal Endpoints (Frontend consumes these)
- `GET /projects` -> List user projects
- `GET /projects/:id/blueprint` -> Fetch latest blueprint
- `POST /projects/:id/blueprint/revision` -> Create a new revision
- `POST /projects/:id/inspect` -> Trigger manual inspection on a commit
- `GET /projects/:id/deviations` -> Fetch drift history (chart data)
- `GET /projects/:id/inspections/:inspect_id/trace` -> Fetch the causal graph

### Connector Proxy Endpoints
- `POST /api/connectors/github/sync` -> Manually trigger a GitHub sync
- `GET /api/connectors/status` -> Check health of all connected APIs

## 2. Webhooks (Receiving Data)
- `POST /api/webhooks/github` -> Receives push/pull_request events.
- `POST /api/webhooks/vercel` -> Receives deployment events.
- `POST /api/webhooks/inngest` -> Inngest internal callbacks.

**Security:** All webhooks require signature verification (using `crypto.timingSafeEqual` against the provider's secret).

## 3. Standardized Connector Output (Zod Shape)
Every normalized connector output validates against:
```typescript
export const NormalizedCommitSchema = z.object({
  id: z.string(),
  sha: z.string(),
  message: z.string(),
  author: z.string(),
  timestamp: z.date(),
  repo: z.string(),
  branch: z.string(),
  changed_files: z.array(z.string()),
  raw_url: z.string().url()
});
```

## 4. Error Handling
- All API routes return a standard format:
```json
{
  "success": false,
  "error": "RATE_LIMIT_EXCEEDED",
  "message": "GitHub API rate limit hit. Please wait."
}
```