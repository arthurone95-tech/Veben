import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "History - Veben Documentation",
  description: "The unified project timeline in Veben — revisions, inspections, deviations, and more.",
};

export default function HistoryDocsPage() {
  return (
    <DocsShell
      title="History"
      description="One timeline for everything that happened to a project."
    >
      <DocSection title="What History shows">
        <p>
          The History page presents a single, filterable timeline per project. Every type of event
          that matters to a project appears together, newest first, so you can reconstruct what
          happened without jumping between tools.
        </p>
      </DocSection>

      <DocSection title="Event types">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Revisions</strong> — Blueprint updates, with the version and the reason.
          </li>
          <li>
            <strong>Inspections</strong> — causal traces launched from Drift or As-Built, with their
            source and resolved state.
          </li>
          <li>
            <strong>Deviations</strong> — recorded Deviation scores, with the band and whether the
            threshold was exceeded.
          </li>
          <li>
            <strong>Foundation events</strong> — Foundation rule breaches, with the matched text and
            the rule that was violated.
          </li>
          <li>
            <strong>Commits</strong> — synced Git history, with author, branch, and message.
          </li>
        </ul>
      </DocSection>

      <DocSection title="Filtering">
        <p>
          Use the filter to look at one type of event at a time — for example, only Deviations to
          see the Trend, or only Foundation events to audit rule breaches. Events that relate to
          the same project are grouped chronologically.
        </p>
      </DocSection>
    </DocsShell>
  );
}