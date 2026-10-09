"use client";

import * as React from "react";
import { FileTextIcon, GitCommitIcon, ShieldCheckIcon } from "lucide-react";
import type { FoundationInspectView, FoundationResolutionView } from "@/lib/actions/foundation";

/**
 * Evidence blocks shared by the two places a Foundation violation can be opened:
 * the Inspect dialog on Drift and the expanded row on the Foundation Violations
 * page.
 *
 * Both surfaces render these same components from the same projections, so a
 * fact cannot appear on one and be missing from the other: the layout around
 * them may differ, the blocks themselves do not. Everything here is display
 * only. It reads fields the server actions already return and computes nothing.
 */

/** Commits are shown short in running text; the full sha is in the Commits block. */
export function shortSha(sha: string | null): string | null {
  return sha ? sha.slice(0, 7) : null;
}

export function PathChips({ paths, tone }: { paths: string[]; tone: string }) {
  if (paths.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {paths.map((path) => (
        <span
          key={path}
          className={`inline-flex max-w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 font-mono text-[11px] ${tone}`}
        >
          <FileTextIcon className="size-3 shrink-0" />
          {path}
        </span>
      ))}
    </div>
  );
}

/** A titled group of evidence. */
export function EvidenceSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-1.5" aria-label={title}>
      <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {icon}
        {title}
      </p>
      {children}
    </section>
  );
}

/**
 * The automatic proof, as the action projected it.
 *
 * Every field is optional because absence is the point: a human resolution has
 * no proof block at all, so reaching this component means the repository was
 * walked and this is what was established. `showHeading` is off where the
 * surrounding surface already states that the repository was verified.
 */
export function AutomaticProof({
  resolution,
  showHeading = true,
}: {
  resolution: FoundationResolutionView;
  showHeading?: boolean;
}) {
  const proof = resolution.automaticProof;
  return (
    <div className="space-y-1.5" data-testid="resolution-automatic">
      {showHeading ? (
        <p className="flex items-center gap-1.5 text-sm font-medium text-on-track">
          <ShieldCheckIcon className="size-3.5 shrink-0" />
          Verified against the repository&apos;s current state
        </p>
      ) : null}
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {proof?.verifiedCommit ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Verified commit</dt>
            <dd className="truncate font-mono">{shortSha(proof.verifiedCommit)}</dd>
          </div>
        ) : null}
        {proof?.verifiedTree ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Verified tree</dt>
            <dd className="truncate font-mono">{shortSha(proof.verifiedTree)}</dd>
          </div>
        ) : null}
        {proof?.mode ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Mode</dt>
            <dd className="truncate">{proof.mode}</dd>
          </div>
        ) : null}
        {proof?.ancestry ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Relation to detection</dt>
            <dd className="truncate">{proof.ancestry}</dd>
          </div>
        ) : null}
        {typeof proof?.pathsExamined === "number" ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Paths examined</dt>
            <dd className="truncate">{proof.pathsExamined}</dd>
          </div>
        ) : null}
        {typeof proof?.contentReads === "number" ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Files read</dt>
            <dd className="truncate">{proof.contentReads}</dd>
          </div>
        ) : null}
      </dl>
      {proof?.pathsSample && proof.pathsSample.length > 0 ? (
        <PathChips paths={proof.pathsSample} tone="border-on-track/30 bg-on-track-soft text-on-track" />
      ) : null}
      {proof?.note ? <p className="text-xs text-muted-foreground">{proof.note}</p> : null}
    </div>
  );
}

/** Set when the repository could not be fully read, so a breach elsewhere was never ruled out. */
export function CoverageNote({ view }: { view: FoundationInspectView }) {
  if (view.coverageComplete !== false) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="coverage-note">
      The repository could not be fully read
      {view.unknownBecause ? ` (${view.unknownBecause})` : ""}, so the absence of a breach elsewhere
      was never established.
    </p>
  );
}

/**
 * The commit that breached the rule, who and where it came from, the first
 * breaching commit, and the commits the evaluator cited.
 *
 * `showLatest` adds the newest commit still breaching when it is neither the
 * commit shown nor the first. The violations page already prints that commit in
 * its own detection block, so it turns this off to avoid saying it twice.
 */
export function CommitsSection({
  view,
  showLatest = true,
}: {
  view: FoundationInspectView;
  showLatest?: boolean;
}) {
  const latest =
    showLatest &&
    view.latestCommitSha &&
    view.latestCommitSha !== view.commit?.sha &&
    view.latestCommitSha !== view.firstCommitSha
      ? view.latestCommitSha
      : null;
  const hasFirst = Boolean(view.firstCommitSha && view.firstCommitSha !== view.commit?.sha);

  if (!view.commit && !hasFirst && !latest && view.evidenceCommits.length === 0) return null;

  return (
    <EvidenceSection title="Commits" icon={<GitCommitIcon className="size-3.5" />}>
      {view.commit ? (
        <div className="space-y-0.5 text-xs">
          <p className="font-mono">{view.commit.sha}</p>
          <p className="text-sm text-muted-foreground">{view.commit.message}</p>
          <p className="text-muted-foreground">
            {view.commit.author}
            {view.commit.branch ? ` · ${view.commit.branch}` : ""}
          </p>
        </div>
      ) : null}
      {hasFirst ? (
        <p className="text-xs text-muted-foreground">
          First breaching commit{" "}
          <span className="font-mono text-foreground/80">{view.firstCommitSha}</span>
        </p>
      ) : null}
      {latest ? (
        <p className="text-xs text-muted-foreground">
          Latest breach seen at <span className="font-mono text-foreground/80">{latest}</span>
        </p>
      ) : null}
      {view.evidenceCommits.length > 0 ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Commits cited by the evaluator ({view.evidenceCommits.length})
          </summary>
          <ul className="mt-1.5 space-y-0.5">
            {view.evidenceCommits.map((c) => (
              <li key={c.sha} className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono">{c.sha.slice(0, 7)}</span>
                <span className="text-muted-foreground">{c.message}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </EvidenceSection>
  );
}

/**
 * The diff for the matched files only. Never rendered as an empty section:
 * either there is a patch, or the reason it could not be read is stated.
 */
export function DiffsSection({ view }: { view: FoundationInspectView }) {
  if (view.diffs.length > 0) {
    return (
      <EvidenceSection title="Diff of matched files">
        <div className="space-y-2">
          {view.diffs.map((d) => (
            <div key={d.path} className="space-y-1">
              <p className="font-mono text-xs">
                <span className="text-muted-foreground">{d.status}</span> {d.path}
              </p>
              {d.patch ? (
                <pre className="max-h-48 overflow-x-auto rounded border border-border bg-muted/50 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                  {d.patch}
                </pre>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No textual patch for this file (binary, renamed, or too large to cap).
                </p>
              )}
            </div>
          ))}
        </div>
      </EvidenceSection>
    );
  }
  if (view.diffsUnavailable) {
    return <p className="text-xs text-muted-foreground">{view.diffsUnavailable}</p>;
  }
  return null;
}

/** The branches a repository-wide pass read. */
export function BranchesExamined({ view }: { view: FoundationInspectView }) {
  if (view.branches.length === 0) return null;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        Branches examined ({view.branches.length})
      </summary>
      <ul className="mt-1.5 flex flex-wrap gap-2">
        {view.branches.map((b) => (
          <li key={`${b.name}-${b.commitSha}`} className="text-muted-foreground">
            <span className="font-mono text-foreground/80">{b.name}</span>
            {b.readable ? "" : " · not readable"}
          </li>
        ))}
      </ul>
    </details>
  );
}
