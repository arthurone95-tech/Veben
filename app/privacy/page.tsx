import { Metadata } from "next";
import MarketingLayout from "@/components/layout/marketing-layout";

export const metadata: Metadata = {
  title: "Privacy Policy - Veben",
  description: "Veben Privacy Policy. How we collect, use, and protect your data.",
};

export default function PrivacyPage() {
  return (
    <MarketingLayout>
      <div className="space-y-12">
        <h1 className="text-4xl font-bold text-center">Privacy Policy</h1>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Introduction</h2>
          <p className="text-muted-foreground max-w-2xl">
            Welcome to Veben. This privacy policy explains how we collect, use, and
            protect your information when you use our service.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Information We Collect</h2>

          <h3 className="text-xl font-medium mb-4">Account Information</h3>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>Email address and password (for account creation)</li>
            <li>Full name and profile information</li>
            <li>Authentication data via Supabase Auth</li>
          </ul>

          <h3 className="text-xl font-medium mb-4">Usage Data</h3>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>Project and blueprint metadata</li>
            <li>Deviation scores and inspection history</li>
            <li>Commit and deployment information from connected GitHub and Vercel accounts</li>
            <li>Error logs from Sentry integration (anonymized)</li>
          </ul>

          <h3 className="text-xl font-medium mb-4">Integration Data</h3>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>GitHub repository metadata (commits, PRs, branches)</li>
            <li>Vercel deployment status and URLs</li>
            <li>Sentry error group information</li>
            <li>NVIDIA embedding vectors for deviation calculation</li>
            <li>Foundation rules you define and the evidence used to evaluate them (changed files and commit metadata)</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">How We Use Your Information</h2>
          <p className="text-muted-foreground">
            We use your information to provide and improve the Veben service, including:
          </p>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>Calculating deviation between your Blueprint and deployed code</li>
            <li>Providing Inspection features to trace errors to their root cause</li>
            <li>Sending analytics via PostHog (product usage data)</li>
            <li>Processing webhooks from GitHub, Vercel, and Sentry</li>
            <li>Generating revision suggestions via NVIDIA API</li>
            <li>Evaluating Foundation rules (non-negotiable constraints) against commit data; only rules that our deterministic evaluators cannot decide are sent to the NVIDIA API for refinement</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Data Storage and Security</h2>
          <p className="text-muted-foreground">
            Your data is stored securely in PostgreSQL via Supabase. Key security
            measures include:
          </p>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>Row Level Security (RLS) policies enforce workspace isolation</li>
            <li>Access tokens for external services are encrypted at rest with AES-256-GCM (WebCrypto) before storage</li>
            <li>All logging pipelines filter out fields matching /token|secret|key/i</li>
            <li>Environment variables managed securely in Vercel (encrypted at rest)</li>
            <li>JWT-based sessions via Supabase Auth with HTTP-only cookies</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Cookie Settings</h2>
          <p className="text-muted-foreground">
            Veben uses cookies and similar tracking technologies to provide, protect,
            and improve our Service. This section explains what cookies we use and
            your choices regarding them.
          </p>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>
              <strong>Essential cookies:</strong> These are required for the website
              to function properly. They enable core functionality such as authentication,
              security, and accessibility. These cookies cannot be disabled.
            </li>
            <li>
              <strong>Analytics cookies:</strong> These allow us to recognize and
              count the number of visitors and see how visitors move around our website
              when they do so. This helps us improve the way our website works,
              for example, by ensuring users are finding what they are looking for.
            </li>
            <li>
              <strong>Functionality cookies:</strong> These are used to recognize you
              when you return to our Service. We&apos;ll personalize our content for you,
              remember your choices, and track your preferences.
            </li>
          </ul>
          <p className="mt-4 text-sm text-muted-foreground">
            You can manage cookie preferences or withdraw your consent at any time
            through your browser settings. Please note that disabling cookies may
            impact the functionality of the Service.
          </p>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Your Rights</h2>
          <p className="text-muted-foreground">You have the right to:</p>
          <ul className="list-disc list-inside text-muted-foreground space-y-2">
            <li>Access your personal data stored with Veben</li>
            <li>Request correction of inaccurate data</li>
            <li>Request deletion of your account and personal data (GDPR/CCPA compliant)</li>
            <li>Opt-out of analytics tracking (PostHog)</li>
            <li>Review and revoke connected integrations (GitHub, Vercel, Sentry)</li>
          </ul>
        </section>

        <section className="space-y-8">
          <h2 className="text-2xl font-semibold">Changes to This Policy</h2>
          <p className="text-muted-foreground max-w-2xl">
            We may update this privacy policy from time to time. We will notify
            of any changes by posting the new privacy policy on this page and
            updating the &quot;last updated&quot; date.
          </p>
        </section>

        <div className="mt-8 pt-8 border-t border-border text-sm text-muted-foreground">
          <p>Last updated: September 2026</p>
          <p>
            If you have questions about this privacy policy, contact us at{" "}
            <a href="mailto:vebenhq@gmail.com" className="underline text-primary">
              vebenhq@gmail.com
            </a>
          </p>
        </div>
      </div>
    </MarketingLayout>
  );
}