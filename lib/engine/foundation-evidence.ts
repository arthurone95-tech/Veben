/**
 * Foundation commit evidence (docs/20 Group A step 2).
 *
 * Both As-Built capture (`lib/engine/capture.ts`) and Drift sync
 * (`lib/actions/sync.ts`) need the same thing before they can scan Foundation
 * rules: the bounded per-commit file evidence the deterministic evaluators read.
 * That logic used to exist twice, and the two copies had drifted - which is how
 * a scan could report "satisfied" from a file list that was never fetched.
 *
 * This module is the one implementation. It fixes the two structural limits of
 * the old duplicated block:
 *
 *   1. The window is 25 commits but only the newest 5 get file detail, because
 *      detail is one API call per commit. The gap is now explicit per commit
 *      (`fileEvidenceFetched: false`) instead of being indistinguishable from
 *      "this commit touched no files", so the evaluators answer `insufficient`
 *      where they previously claimed a clean result (docs/20 Group A step 4).
 *   2. A detail failure is reported, not swallowed. The scan still runs - an
 *      unavailable endpoint must not block the capture that triggered it - but
 *      the caller can say the evidence was incomplete.
 *
 * Nothing here persists. `changedFilesBySha` is returned so the caller can keep
 * storing the examined file list on the commit row, exactly as before.
 */

import { fetchGitHubCommitDetail } from "@/lib/connectors/github";
import type { NormalizedCommit } from "@/lib/connectors/schemas";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";
import { capPatchPerFile, type ScannableCommit, type ScannableFileInfo } from "./foundation-evaluators";

/** Commits considered by a scan. Matches the connector's default page size. */
export const FOUNDATION_COMMIT_WINDOW = 25;

/**
 * Commits whose changed files are fetched in full. One API call each, so this
 * stays small: the newest commits are the ones a user can still act on.
 * Commits past this limit are still scanned on their message, and their
 * file-based verdicts are honestly `insufficient`.
 */
export const FOUNDATION_DETAIL_COMMIT_LIMIT = 5;

export interface FoundationDetailFailure {
  sha: string;
  /** Sanitized, credential-free reason. Never diff or response content. */
  message: string;
}

export interface FoundationEvidence {
  /** Commits in evaluator shape, oldest call site order preserved. */
  scannableCommits: ScannableCommit[];
  /** Per-commit file paths to persist on the commit row. */
  changedFilesBySha: Map<string, string[]>;
  /** Commits whose detail could not be read. Empty when the scan is complete. */
  detailFailures: FoundationDetailFailure[];
}

/**
 * Build the evaluator-shaped commit list for a scan.
 *
 * `fetchDetail` is injectable so the evidence contract can be tested without a
 * network; production passes GitHub's commit-detail endpoint.
 */
export async function buildFoundationEvidence(
  commits: NormalizedCommit[],
  fetchDetail: (sha: string) => Promise<Awaited<ReturnType<typeof fetchGitHubCommitDetail>>>,
): Promise<FoundationEvidence> {
  const window = commits.slice(0, FOUNDATION_COMMIT_WINDOW);
  const detailShas = new Set(window.slice(0, FOUNDATION_DETAIL_COMMIT_LIMIT).map((c) => c.sha));

  const settled = await Promise.allSettled(
    window.filter((c) => detailShas.has(c.sha)).map(async (c) => ({ sha: c.sha, files: await fetchDetail(c.sha) })),
  );

  const filesBySha = new Map<string, Awaited<ReturnType<typeof fetchGitHubCommitDetail>>>();
  const detailFailures: FoundationDetailFailure[] = [];
  settled.forEach((result, idx) => {
    const sha = window[idx]?.sha;
    if (!sha) return;
    if (result.status === "fulfilled") {
      filesBySha.set(sha, result.value.files);
    } else {
      detailFailures.push({ sha, message: safeFailureMessage(result.reason, "commit detail unavailable") });
    }
  });

  const changedFilesBySha = new Map<string, string[]>();
  const scannableCommits: ScannableCommit[] = window.map((commit) => {
    const files = filesBySha.get(commit.sha);
    if (!files) {
      // Not examined: the stored list is whatever the connector recorded, which
      // for these commits is empty. The evaluators must not read that as
      // "this commit changed nothing".
      return {
        sha: commit.sha,
        message: commit.message,
        changedFiles: commit.changed_files ?? [],
        changedFileDiffs: null,
        changedFileInfo: null,
        fileEvidenceFetched: false,
      };
    }

    const paths = files.map((f) => f.filename);
    changedFilesBySha.set(commit.sha, paths);

    const info: ScannableFileInfo[] = files.map((f) => ({
      filename: f.filename,
      status: f.status,
      type: f.type,
      previousFilename: f.previousFilename,
    }));

    return {
      sha: commit.sha,
      message: commit.message,
      changedFiles: paths,
      changedFileDiffs: Object.fromEntries(files.map((f) => [f.filename, capPatchPerFile(f.patch)] as const)),
      changedFileInfo: info,
      fileEvidenceFetched: true,
    };
  });

  return { scannableCommits, changedFilesBySha, detailFailures };
}
