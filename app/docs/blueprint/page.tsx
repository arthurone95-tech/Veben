import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Blueprint - Veben Documentation",
  description: "Write, lock, and revise your project intent with Veben's Blueprint.",
};

export default function BlueprintDocsPage() {
  return (
    <DocsShell
      title="Blueprint"
      description="The locked, plain-English intent your project is measured against."
    >
      <DocSection title="Creating a Blueprint">
        <p>
          From the <a href="/blueprint">Blueprint</a> page, select a project and write the intended
          behavior of the system. Blueprint content supports markdown, which makes it easy to
          structure goals, scope, and constraints.
        </p>
        <p>
          A project does not need a Blueprint to exist, but Deviation cannot be measured without
          one.
        </p>
      </DocSection>

      <DocSection title="Foundation">
        <p>
          Foundation rules are non-negotiable constraints you attach to a project, such as
          &quot;the data layer must not be moved into the client&quot;. When an incoming commit
          breaches a rule, Veben records a Foundation violation and surfaces an alert.
        </p>
        <p>
          Foundation violations are flag-only: they raise the issue prominently rather than blocking
          a build. Use them to keep critical constraints visible.
        </p>
      </DocSection>

      <DocSection title="Locking a Blueprint">
        <p>
          Locking freezes the current version of the Blueprint. Locked entries are immutable:
          editing one does not silently change the True North.
        </p>
        <p>
          Locking the first version is what enables syncing and Deviation scoring for the project.
        </p>
      </DocSection>

      <DocSection title="Revisions">
        <p>
          When intent changes, you do not edit the locked Blueprint in place. Instead you create a{" "}
          <strong>Revision</strong>, which records:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>the previous content and the new content,</li>
          <li>the reason for the revision, and</li>
          <li>optionally the commit that triggered the change.</li>
        </ul>
        <p>
          Revisions appear in the Revision Log, and differences can be reviewed on the diff page.
          The same project semantics power the &quot;Suggest revision&quot; feature when the
          revision model is configured.
        </p>
      </DocSection>
    </DocsShell>
  );
}