import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Connections - Veben Documentation",
  description: "Read-only GitHub, Vercel, and Sentry connections in Veben.",
};

export default function ConnectionsDocsPage() {
  return (
    <DocsShell
      title="Connections"
      description="Read-only integrations that feed the As-Built picture."
    >
      <DocSection title="What read-only connections mean">
        <p>
          Veben reads data from your tools and never writes to them. Connecting a provider gives
          Veben view access so it can build the As-Built picture — commits, deployments, and errors —
          without touching your repositories, builds, or projects. Revoking a connection is a
          one-click action on the Connections page.
        </p>
      </DocSection>

      <DocSection title="GitHub">
        <p>
          Connecting GitHub authorizes Veben to read repository data for As-Built and Deviation:
          commits, messages, authors, and branches for the connected workspace. Webhook push events
          trigger fresh snapshots, and Veben can also keep captured snapshots updated on a schedule.
        </p>
        <p>
          The app-owned OAuth flow stores your access token encrypted (AES-256-GCM) in your
          workspace&apos;s credentials record.
        </p>
      </DocSection>

      <DocSection title="Vercel">
        <p>
          The Vercel connection brings deployment events into the As-Built picture: which production
          release is live, its state, and which commit it corresponds to. Connect it with a read
          token and register the Veben webhook endpoint in Vercel, following the guided steps on the
          Connections page.
        </p>
      </DocSection>

      <DocSection title="Sentry">
        <p>
          The Sentry connection feeds normalized error groups into the Runtime Error node of the
          Inspect chain: titles, levels, counts, releases, and status. Connect it with a read token
          and register the webhook, again following the guided steps in the app.
        </p>
      </DocSection>
    </DocsShell>
  );
}