import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Getting Started - Veben Documentation",
  description: "Create an account, workspace, and project in Veben.",
};

export default function GettingStartedPage() {
  return (
    <DocsShell
      title="Getting Started"
      description="From sign-up to a tracked Blueprint in a few minutes."
    >
      <DocSection title="Create an account">
        <p>
          Go to <a href="/signup">the sign-up page</a> and create an account. Confirm your email if
          the sign-up flow asks you to. An account is tied to you, not to a single team — your
          workspaces, projects, and subscription all belong to you.
        </p>
      </DocSection>

      <DocSection title="Create a workspace">
        <p>
          After signing in, open the workspace switcher in the sidebar and choose{" "}
          <strong>New workspace</strong>. Give it a name. Analytics only work inside a workspace, so
          you need one to start.
        </p>
      </DocSection>

      <DocSection title="Create a project">
        <p>
          On the <Link href="/projects">Projects</Link> page, create a project inside your
          workspace. You can add the repository URL later.
        </p>
        <p>
          Each project is where Veben compares your Blueprint against what actually ships. For a
          project to produce Deviation, it needs a locked Blueprint and, ideally, connected data
          sources.
        </p>
      </DocSection>

      <DocSection title="Write your Blueprint">
        <p>
          Open <a href="/blueprint">Blueprint</a>, select the project, and write down the intended
          behavior of the system in plain English. Markdown is supported.
        </p>
        <p>
          When you are happy with a version, <strong>lock it</strong>. Locking makes that version
          the immutable True North that Deviation is measured against. Any later change becomes a
          revision that requires a reason.
        </p>
      </DocSection>

      <DocSection title="Connect data sources (optional)">
        <p>
          The more Veben can read, the better the As-Built picture. On the{" "}
          <a href="/connections">Connections</a> page you can authorize GitHub, Vercel, and Sentry —
          all read-only. Webhook events and scheduled syncing keep the picture fresh.
        </p>
      </DocSection>
    </DocsShell>
  );
}