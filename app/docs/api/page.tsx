import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "API - Veben Documentation",
  description: "Reference for the API endpoints Veben currently exposes.",
};

function Endpoint({
  method,
  path,
  purpose,
  auth,
  params,
  request,
  response,
  errors,
  authorization,
}: {
  method: string;
  path: string;
  purpose: React.ReactNode;
  auth: React.ReactNode;
  params?: React.ReactNode;
  request?: React.ReactNode;
  response: React.ReactNode;
  errors?: React.ReactNode;
  authorization: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card/40 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-xs font-semibold text-primary">
          {method}
        </span>
        <code className="break-all font-mono text-sm">{path}</code>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{purpose}</p>
      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="font-medium">Authentication</dt>
          <dd className="mt-1 text-muted-foreground">{auth}</dd>
        </div>
        {params ? (
          <div>
            <dt className="font-medium">Parameters</dt>
            <dd className="mt-1 text-muted-foreground">{params}</dd>
          </div>
        ) : null}
        {request ? (
          <div>
            <dt className="font-medium">Example request</dt>
            <dd className="mt-1">
              <pre className="overflow-x-hidden break-words rounded-md bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {request}
              </pre>
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium">Response</dt>
          <dd className="mt-1">
            <pre className="overflow-x-hidden break-words rounded-md bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {response}
            </pre>
          </dd>
        </div>
        {errors ? (
          <div>
            <dt className="font-medium">Errors</dt>
            <dd className="mt-1 text-muted-foreground">{errors}</dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium">Authorization behavior</dt>
          <dd className="mt-1 text-muted-foreground">{authorization}</dd>
        </div>
      </dl>
    </section>
  );
}

export default function ApiDocsPage() {
  return (
    <DocsShell
      title="API documentation"
      description="Reference for the endpoints Veben exposes today. Only real, implemented endpoints are listed."
    >
      <DocSection title="Overview">
        <p>
          Veben does not yet offer a public REST API for third parties. The endpoints below are the
          communication surfaces Veben uses with connectors, scheduled jobs, and payment providers.
          They are documented for administrators and for anyone integrating with a self-hosted
          Veben deployment.
        </p>
        <p>
          Endpoints marked <strong>internal</strong> are not part of a public API contract and may
          change without notice.
        </p>
      </DocSection>

      <div className="space-y-4">
        <Endpoint
          method="GET"
          path="/api/connectors/github/oauth"
          purpose="Starts the app-owned GitHub OAuth flow for a workspace so Veben can read repository data."
          auth="Session cookie (Supabase auth). Redirects to /login when unauthenticated."
          params={
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <code>ws</code> (required) — the workspace id. The caller must own the workspace, or
                the flow bounces back to /connections.
              </li>
            </ul>
          }
          response={<span>302 redirect to the GitHub authorization page.</span>}
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>Missing or invalid <code>ws</code> → redirect to /connections.</li>
              <li>GITHUB_CLIENT_ID not configured → redirect to /connections?error=not_configured.</li>
            </ul>
          }
          authorization="Workspace ownership is checked server-side before the authorization URL is created."
        />

        <Endpoint
          method="GET"
          path="/api/connectors/github/oauth/callback"
          purpose="Completes GitHub OAuth: verifies state, exchanges the code, and stores the encrypted access token for the workspace."
          auth="Session cookie (Supabase auth) plus the OAuth state cookie set by the start endpoint."
          params={
            <ul className="list-disc space-y-1 pl-4">
              <li><code>code</code> — OAuth authorization code.</li>
              <li><code>state</code> — the state value; must match the value stored in the httpOnly cookie.</li>
              <li><code>error</code> — present when the user denied access.</li>
            </ul>
          }
          response={<span>302 redirect to /connections?ws=&lt;id&gt;&amp;connected=1 on success; /connections?error=oauth_failed otherwise.</span>}
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>State mismatch, missing code, or denied consent → redirected with <code>oauth_failed</code>.</li>
              <li>GITHUB_CLIENT_ID / SECRET not configured → <code>not_configured</code>.</li>
            </ul>
          }
          authorization="The pending workspace is re-verified against the session user; tokens are encrypted (AES-256-GCM) before being stored."
        />

        <Endpoint
          method="POST"
          path="/api/webhooks/github"
          purpose="Receives GitHub repository webhooks (push and other events) to trigger As-Built capture and auto-inspection."
          auth="HMAC-SHA256 signature in the x-hub-signature-256 header against GITHUB_WEBHOOK_SECRET; X-GitHub-Event and X-GitHub-Delivery headers."
          request={
            <span>{`POST /api/webhooks/github\nx-github-event: push\nx-github-delivery: 3f0a...\nx-hub-signature-256: sha256=<hex digest>\n{"repository":{"full_name":"acme/web"}}`}</span>
          }
          response={<span>200 OK (acknowledged). Duplicate deliveries are acknowledged and ignored.</span>}
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>401 — missing or invalid signature.</li>
              <li>400 — unparseable body.</li>
            </ul>
          }
          authorization="The repository full_name is matched against connected projects by server-side lookup; no session required (provider-to-Veben)."
        />

        <Endpoint
          method="POST"
          path="/api/webhooks/vercel"
          purpose="Receives Vercel deployment webhooks to capture deployment state into As-Built."
          auth="HMAC-SHA1 signature in the x-vercel-signature header against VERCEL_WEBHOOK_SECRET."
          request={
            <span>{`POST /api/webhooks/vercel\nx-vercel-signature: <hex digest>\n{"type":"deployment.created","payload":{"id":"dpl_x","project":{"id":"prj_x"}}}`}</span>
          }
          response={<span>200 OK; processed or acknowledged.</span>}
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>401 — invalid signature.</li>
              <li>400 — invalid body.</li>
            </ul>
          }
          authorization="Deployment events are matched to connected Vercel projects server-side by external project id."
        />

        <Endpoint
          method="POST"
          path="/api/webhooks/sentry"
          purpose="Receives Sentry issue/event webhooks to feed normalized error groups into Inspect."
          auth="HMAC-SHA256 signature in the x-sentry-signature header against SENTRY_WEBHOOK_SECRET."
          request={
            <span>{`POST /api/webhooks/sentry\nx-sentry-signature: <hex digest>\n{"project":{"slug":"acme-web"},"data":{"event":{"event_id":"x"}}}`}</span>
          }
          response={<span>200 OK; processed or acknowledged.</span>}
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>401 — invalid signature.</li>
              <li>400 — invalid body.</li>
            </ul>
          }
          authorization="Sentry project slugs are matched to connected projects server-side; no session required."
        />

        <Endpoint
          method="GET"
          path="/api/cron"
          purpose="Scheduled As-Built capture across connected projects (called by Vercel Cron)."
          auth={<span>Bearer token in the Authorization header matching <code>CRON_SECRET</code>.</span>}
          params={
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <code>project</code> (optional) — restrict capture to a single project id.
              </li>
            </ul>
          }
          request={<span>{`GET /api/cron\nAuthorization: Bearer <CRON_SECRET>`}</span>}
          response={
            <span>{`{"captured":3,"projects":3,"results":[{"projectId":"…","ok":true},{"projectId":"…","ok":true}]}`}</span>
          }
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>401 — missing or mismatched bearer token.</li>
            </ul>
          }
          authorization="No user session; protected by the CRON_SECRET bearer token. Marked internal."
        />

        <Endpoint
          method="POST"
          path="/api/stripe/webhook"
          purpose="Receives Stripe subscription lifecycle events (Phase 4 M3) to keep the user's subscription state in sync."
          auth={
            <span>
              Signed by Stripe using the webhook signing secret <code>STRIPE_WEBHOOK_SECRET</code>,
              verified with the <code>stripe-signature</code> header via the Stripe SDK.
            </span>
          }
          request={
            <span>{`POST /api/stripe/webhook\nstripe-signature: t=<ts>,v1=<sig>\n{"id":"evt_…","type":"customer.subscription.updated","data":{"object":{…}}}`}</span>
          }
          response={
            <span>{`{"received":true}`} on success. Events that do not affect subscriptions are acknowledged and ignored.</span>
          }
          errors={
            <ul className="list-disc space-y-1 pl-4">
              <li>400 — missing signature.</li>
              <li>401 — invalid signature.</li>
              <li>503 — webhook secret not configured.</li>
              <li>500 — processing failed.</li>
            </ul>
          }
          authorization="No user session; verified by Stripe signature. Processing is idempotent (webhook event id)."
        />
      </div>

      <DocSection title="Availability note">
        <p>
          None of these endpoints constitute a public, stable API. The client-side application talks
          to Veben through Next.js server actions, which are not covered here. If a public REST API
          is added in the future, it will be documented separately.
        </p>
      </DocSection>
    </DocsShell>
  );
}