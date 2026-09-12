import type { Metadata } from "next";
import { DocsShell, DocSection } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Drift - Veben Documentation",
  description: "Understand Deviation scores, bands, and how Drift works in Veben.",
};

export default function DriftDocsPage() {
  return (
    <DocsShell
      title="Drift"
      description="The gap between what you meant and what actually shipped."
    >
      <DocSection title="What Deviation means">
        <p>
          Deviation is a number between 0% and 100% that measures how far the As-Built system —
          the code and releases Veben can read — has drifted from the locked Blueprint. 0% means
          the implementation matches intent; a rising score means the two have diverged.
        </p>
        <p>
          Every sync (a provider webhook, a scheduled capture, or a manual sync) compares the latest
          snapshot against the Blueprint and records a new Deviation score, which feeds the Drift
          chart and the project&apos;s Trend over time.
        </p>
      </DocSection>

      <DocSection title="How the score works">
        <p>
          Each comparison produces a score in a 0–1 range that the UI shows as a percentage. The
          comparison method used for a given snapshot is recorded, because interpretations differ
          between modes.
        </p>
      </DocSection>

      <DocSection title="Embeddings vs lexical fallback">
        <p>
          Veben supports two comparison methods:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Lexical fallback</strong> — a keyword-based comparison of the Blueprint against
            commit content. It is always available and does not need AI configuration.
          </li>
          <li>
            <strong>Embeddings</strong> — a semantic comparison that understands meaning rather than
            exact words. It is enabled per environment when the embeddings provider is configured.
          </li>
        </ul>
        <p>
          When embeddings are not enabled, the Drift card notes that comparisons use the basic
          lexical fallback. Scores in the two modes use their own calibrated thresholds.
        </p>
      </DocSection>

      <DocSection title="Current Deviation bands">
        <p>Each score falls into one of three bands:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong>On track</strong> — implementation stays close to intent.</li>
          <li>
            <strong>Minor deviation</strong> — a noticeable divergence; worth keeping an eye on.
          </li>
          <li>
            <strong>Major deviation</strong> — a significant divergence from the Blueprint; the &quot;Inspect&quot;
            flow is the right next step.
          </li>
        </ul>
        <p>
          Band thresholds are method-specific: the lexical mode uses a lower bar (minor from 20%,
          major from 50%), while the embeddings mode uses its calibrated thresholds (minor from 58%,
          major from 75%). Major deviations set the threshold-exceeded flag that drives alerts and
          automatic inspection.
        </p>
      </DocSection>

      <DocSection title="Interpreting Minor and Major deviation">
        <p>
          A minor deviation is a warning sign: scope, wording, or implementation has started to
          drift from the locked intent. Review the recent commits in History to decide whether to
          correct course or formally revise the Blueprint.
        </p>
        <p>
          A major deviation means the built system meaningfully diverges from the project&apos;s
          True North. Run Inspect on the deviation to walk the causal chain from the change back to
          the reason behind it before deciding to fix or to revise.
        </p>
      </DocSection>
    </DocsShell>
  );
}