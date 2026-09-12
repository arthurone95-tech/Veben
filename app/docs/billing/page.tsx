import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Billing - Veben Documentation",
  description: "The Free and Pro plans in Veben, and how subscriptions work.",
};

export default function BillingDocsPage() {
  return (
    <DocsShell
      title="Billing"
      description="Free and Pro, upgrading, and managing your subscription."
    >
      <DocSection title="Free plan">
        <p>
          Every Veben feature available today — Blueprint, Foundation, Drift, Inspect,
          Connections, and History — is available on the Free plan. Free is an application-level
          plan: there is no billing record for it, and Free users remain fully valid accounts.
        </p>
      </DocSection>

      <DocSection title="Pro plan">
        <p>
          Pro is a paid subscription billed through Stripe. Pro memberships currently cover the same
          product and are the channel for Pro-only capabilities as they are released. Pro pricing
          is configured per environment through Stripe and shown on the{" "}
          <a href="/pricing">Pricing page</a>.
        </p>
      </DocSection>

      <DocSection title="Upgrading">
        <p>
          From the <a href="/pricing">Pricing page</a> or your <a href="/billing">Billing page</a>,
          choose <strong>Upgrade to Pro</strong>. This opens a Stripe Checkout session in test mode
          during development. You complete payment with Stripe&apos;s hosted flow — Veben never
          handles raw card information.
        </p>
      </DocSection>

      <DocSection title="Managing a subscription">
        <p>
          The Billing page shows your current plan, subscription status, and billing period. Use{" "}
          <strong>Manage billing</strong> to open the Stripe Customer Portal, where invoices,
          payment methods, and plan changes live. Canceling at period end is reflected immediately
          on the Billing page.
        </p>
      </DocSection>
    </DocsShell>
  );
}