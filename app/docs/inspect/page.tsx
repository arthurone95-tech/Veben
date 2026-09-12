import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Inspect - Veben Documentation",
  description: "Trace a deviation back through its causal chain with Veben Inspect.",
};

export default function InspectDocsPage() {
  return (
    <DocsShell
      title="Inspect"
      description="Trace a problem through its causal chain, from intent to runtime error."
    >
      <DocSection title="What Inspect does">
        <p>
          Inspect builds a causal trace for a deviation or an error: it links the intent (the
          Blueprint) to the reason/evidence behind a change, the code that implemented it, the
          deployment that shipped it, and any runtime error that followed. The result is a
          trace graph that answers <em>&quot;why did this happen?&quot;</em> with structure instead
          of guesswork.
        </p>
        <p>
          Inspect can be triggered automatically when a major deviation is detected, or manually
          from the Drift page and the As-Built error list.
        </p>
      </DocSection>

      <DocSection title="The trace chain">
        <p>A trace follows a fixed chain:</p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            <strong>Intent</strong> — the relevant part of the locked Blueprint.
          </li>
          <li>
            <strong>Reason / Evidence</strong> — the attached prompt evidence or reasoning behind
            the change.
          </li>
          <li>
            <strong>Code</strong> — the commit(s) that introduced the change.
          </li>
          <li>
            <strong>Deployment</strong> — the release that shipped it.
          </li>
          <li>
            <strong>Runtime Error</strong> — the errors observed in production, where available.
          </li>
        </ol>
      </DocSection>

      <DocSection title="Prompt evidence limitations">
        <p>
          The Reason/Evidence node is only as good as what was captured. Veben lets you{" "}
          <strong>attach prompt evidence</strong> — the original prompt or reasoning behind a
          change — to an inspection. If no evidence was attached, the node shows exactly that:
          &quot;No prompt evidence captured.&quot;
        </p>
        <p>
          This is an honest limitation: without the prompt, the reason step depends on the context
          Veben can infer from commits and deployments, which is best-effort. Attaching evidence
          when you create an inspection makes the trace significantly more useful.
        </p>
      </DocSection>
    </DocsShell>
  );
}