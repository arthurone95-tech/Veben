import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Troubleshooting - Veben Documentation",
  description: "Common Veben issues and how to fix them.",
};

export default function TroubleshootingDocsPage() {
  return (
    <DocsShell
      title="Troubleshooting"
      description="Common issues and the usual fixes."
    >
      <DocSection title="&quot;Create a workspace first&quot;">
        <p>
          Some pages need a workspace to exist before they can do anything. Create one from the
          sidebar (<strong>New workspace</strong>), then select it in the workspace switcher.
        </p>
      </DocSection>

      <DocSection title="No projects appear in the picker">
        <p>
          The project picker is workspace-scoped. Create a project on the Projects page inside the
          active workspace, then try again.
        </p>
      </DocSection>

      <DocSection title="&quot;Comparisons use basic lexical fallback&quot;">
        <p>
          This message means the embeddings-based Deviation scorer is not enabled for this
          environment. Deviation still works, using the keyword-based lexical method with its own
          thresholds. To enable semantic scoring, the workspace owner must configure the embeddings
          provider (see the environment documentation).
        </p>
      </DocSection>

      <DocSection title="Drift stays empty or does not update">
        <p>
          A project needs a <strong>locked Blueprint</strong> before Deviation can be measured. Then
          make sure data is flowing: connected GitHub (or synced commits), Vercel, and Sentry, and
          that provider webhooks are registered on the Connections page. You can also trigger a sync
          manually from the Drift page.
        </p>
      </DocSection>

      <DocSection title="A provider shows &quot;not connected&quot; or webhooks do not fire">
        <p>
          Follow the guided steps on the Connections page for each provider. The most common cause
          is a mismatched webhook secret: the secret registered in the provider must match the
          environment variable configured for Veben, and the webhook URL must be the app&apos;s{" "}
          <code>/api/webhooks/&lt;provider&gt;</code> endpoint.
        </p>
      </DocSection>

      <DocSection title="Billing says Pro is not configured">
        <p>
          The Billing page reports this when STRIPE_SECRET_KEY or STRIPE_PRO_PRICE_ID has not been
          set for the environment. You remain on the Free plan in the meantime.
        </p>
      </DocSection>

      <DocSection title="Something still looks wrong">
        <p>
          Use the <a href="/contact">Contact</a> page. Include the workspace and project you were
          using and, if possible, the error you saw.
        </p>
      </DocSection>
    </DocsShell>
  );
}