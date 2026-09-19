import { Metadata } from "next";
import Link from "next/link";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Security - Veben",
  description: "Veben Security overview. How we protect your data and ensure compliance.",
};

export default function SecurityPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Security</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Our Security Philosophy</h2>
          <p className="text-muted-foreground max-w-2xl">
            Veben is designed as a connective layer that preserves intent without
            competing with your existing tools. Security is foundational to this
            philosophy.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Authentication & Authorization</h2>

          <h3 className="text-xl font-medium mb-4">Authentication</h3>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              Supabase Auth manages authentication via JWT-based sessions with
              HTTP-only cookies, refreshed in the middleware. Supported strategies:
            </li>
            <ul className="list-inside text-muted-foreground text-sm mt-2 space-y-1">
              <li>Email/password (with email confirmation)</li>
              <li>GitHub OAuth (PKCE, via /auth/callback)</li>
            </ul>
          </ul>

          <h3 className="text-xl font-medium mb-4">Authorization</h3>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              Access is scoped to a single owner per workspace. Every query is
              checked server-side against the authenticated user&apos;s owned
              workspaces and projects.
            </li>
            <li>
              Row Level Security (RLS) policies exist in the database as a
              defense-in-depth layer; application code enforces the ownership
              checks.
            </li>
            <li>
              GitHub connections request the minimum OAuth scope required to read
              public profile data and commits: &quot;read:user&quot;. The connector is
              strictly read-only and never requests private-repo scopes.
            </li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Data Protection</h2>

          <h3 className="text-xl font-medium mb-4">Encryption</h3>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              Connector credentials (GitHub tokens, Vercel API keys, Sentry tokens)
              are encrypted at rest with AES-256-GCM (WebCrypto) before they are
              stored.
            </li>
            <li>
              Environment variables are managed securely in Vercel, encrypted at
              rest, and never hardcoded in source.
            </li>
            <li>All logging pipelines filter out any field matching /token|secret|key/i.</li>
          </ul>

          <h3 className="text-xl font-medium mb-4">Webhook Security</h3>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              All incoming webhooks (GitHub, Vercel, Sentry, Stripe) require
              signature verification using the provider&apos;s webhook secret before
              processing. Verification uses crypto.timingSafeEqual for constant-time
              comparison.
            </li>
            <li>
              Webhook events are logged in the webhook_events table with idempotency
              guarantees.
            </li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Compliance</h2>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              User data is deleted upon account termination, supporting GDPR and
              CCPA compliance requirements.
            </li>
            <li>We do not store code files—only metadata (SHA, author, message).</li>
            <li>Drizzle ORM + Zod validation prevents SQL injection attacks.</li>
            <li>
              Next.js automatically escapes JSX, and markdown rendering uses
              sanitized libraries (rehype-sanitize) to prevent XSS.
            </li>
            <li>Supabase handles CSRF protection via SameSite Lax cookies.</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Threat Model Mitigations (V1)</h2>
          <ul className="list-disc pl-5 text-muted-foreground space-y-2">
            <li>
              Injection attacks: Prevented via Drizzle ORM parameterized queries
              and Zod validation at connector boundaries.
            </li>
            <li>XSS: Next.js JSX escaping + rehype-sanitize for markdown rendering.</li>
            <li>CSRF: Supabase SameSite Lax cookie protection.</li>
            <li>Webhook spoofing: Provider signature verification before processing.</li>
            <li>
              Secret exposure: No secrets hardcoded in source code or committed
              to version control.
            </li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Learn More</h2>
          <p className="text-muted-foreground">
            For detailed information, see our full security documentation:
          </p>
          <div className="mt-4">
            <Link href="/docs" className="underline text-primary hover:text-foreground font-medium">
              View the full security documentation
            </Link>
          </div>
        </section>

        <div className="mt-8 pt-8 border-t border-border text-sm text-muted-foreground">
          <p>Last updated: September 2026</p>
          <p>© {new Date().getFullYear()} Veben. All rights reserved.</p>
          <div className="mt-2 flex justify-center">
            <Link href="/privacy" className="underline text-primary hover:text-foreground mr-4">
              Privacy Policy
            </Link>
            <Link href="/terms" className="underline text-primary hover:text-foreground">
              Terms of Service
            </Link>
          </div>
        </div>
      </div>
    </MarketingLayout>
  );
}