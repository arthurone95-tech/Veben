import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";
import { SupportSection } from "@/components/docs/support-section";

export const metadata: Metadata = {
  title: "Veben Documentation",
  description: "User documentation for Veben — Blueprint, Drift, Inspect, Connections, History, and Billing.",
};

export default function DocsHomePage() {
  return (
    <DocsShell
      title="Veben documentation"
      description="Everything you need to keep what you build aligned with what you meant to build."
    >
      <DocSection title="What is Veben?">
        <p>
          Veben is a semantic connective layer for software development. It does not host your code,
          databases, or models. Instead, it weaves the data of the tools you already use — GitHub,
          Vercel, Sentry — together with human intent as the master thread.
        </p>
        <p>
          You write your project&apos;s intent once, in plain English, as a Blueprint. As your team
          ships, Veben measures how far the built system has drifted from that intent, and helps you
          trace any gap back to the reason it happened.
        </p>
      </DocSection>

      <DocSection title="Sections">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Getting Started</strong> — create an account, a workspace, and your first
            project.
          </li>
          <li>
            <strong>Blueprint</strong> — write and lock intent, add Foundation rules, and revise with
            a reason.
          </li>
          <li>
            <strong>Drift</strong> — understand Deviation scores and how to interpret them.
          </li>
          <li>
            <strong>Inspect</strong> — trace a deviation through its causal chain.
          </li>
          <li>
            <strong>Connections</strong> — read-only GitHub, Vercel, and Sentry integrations.
          </li>
          <li>
            <strong>History</strong> — the unified project timeline.
          </li>
          <li>
            <strong>Billing</strong> — the Free and Pro plans.
          </li>
          <li>
            <strong>API</strong> — reference for the endpoints Veben exposes.
          </li>
          <li>
            <strong>Troubleshooting</strong> — common issues and how to fix them.
          </li>
        </ul>
      </DocSection>

      <SupportSection />
    </DocsShell>
  );
}