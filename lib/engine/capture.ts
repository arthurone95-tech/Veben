/**
 * As-Built capture engine (Phase 2, docs/15 §3.2).
 * Pulls the latest state of a project — GitHub commits, Vercel deployments,
 * Sentry error groups — persists them, and records an As-Built snapshot with
 * an optional Deviation against the current Blueprint.
 *
 * Provider failure policy (Round 3):
 *  - GitHub is the base of an As-Built capture. If it cannot be obtained the
 *    capture FAILS and no snapshot is recorded — never a fake "0 commits" win.
 *  - Vercel and Sentry are enrichments. If they fail, the successful data is
 *    preserved and the result is flagged PARTIAL with the unavailable
 *    providers listed. Failures are never silently swallowed.
 *
 * This module has NO authorization checks; every caller (server actions,
 * webhooks, cron) is responsible for scoping and verification.
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { connectorCredentials, deviations, projects, snapshots } from "@/lib/db/schema";
import { decryptSecret } from "@/lib/connectors/credentials";
import { fetchGitHubCommitDetail, githubConnector, resolveDefaultBranch } from "@/lib/connectors/github";
import { vercelConnector } from "@/lib/connectors/vercel";
import { sentryConnector } from "@/lib/connectors/sentry";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { friendlyProviderMessage, providerDiagnostic, type ProviderDiagnostic } from "@/lib/connectors/errors";
import { upsertCommits, upsertDeployments, upsertErrorGroups } from "@/lib/db/upserts";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { computeDeviation } from "@/lib/engine/deviation-v2";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";
import { shaMatches } from "@/lib/utils/sha-match";
import {
  evaluateFoundationRules,
  scanFoundationSafely,
  type FoundationScanResult,
  type ScannableCommit,
} from "@/lib/engine/foundation";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";
import {
  buildFoundationEvidence,
  FOUNDATION_COMMIT_WINDOW,
  type FoundationEvidence,
} from "@/lib/engine/foundation-evidence";
import type { NormalizedCommit, NormalizedDeployment, NormalizedErrorGroup } from "@/lib/connectors/schemas";

/**
 * The two capture sources (docs/14 #105). `production` is canonical; every
 * canonical reader filters to it. `inspection` is an explicit, request-scoped
 * analysis of another ref that must never become the project's production state.
 */
export type SnapshotSource = "production" | "inspection";

export interface CaptureResult {
  ok: boolean;
  code?: string;
  error?: string;
  snapshotId?: string;
  commitSha?: string;
  deploymentId?: string | null;
  deviation?: number | null;
  deviationId?: string | null;
  band?: DeviationBand | null;
  commits?: number;
  /** Which source this capture came from (production | inspection). */
  source?: SnapshotSource;
  /** The explicit ref an inspection capture was taken from; null for production. */
  inspectionRef?: string | null;
  /** True when some providers succeeded and at least one enrichment failed. */
  partial?: boolean;
  /** Provider labels whose data could not be obtained (Vercel / Sentry). */
  unavailable?: string[];
  /** Safe, credential-free diagnostics for enrichment provider failures. */
  diagnostics?: ProviderDiagnostic[];
  /**
   * Foundation scan outcome for this capture. Present even when the scan
   * failed, so a caller can never read "no violations" as "no breach found"
   * when the scan itself did not complete (docs/20 Group A step 6).
   */
  foundation?: FoundationScanResult;
  /** Commits whose changed files could not be examined during this capture. */
  foundationEvidenceGaps?: string[];
}

type FailedCapture = { ok: false; code: CaptureResult["code"]; error: string };

type Provider = "github" | "vercel" | "sentry";

interface ProviderToken {
  token: string;
  config: Record<string, unknown> | null;
  decryptError: boolean;
}

async function getProviderTokens(workspaceId: string): Promise<Partial<Record<Provider, ProviderToken>>> {
  const rows = await db
    .select()
    .from(connectorCredentials)
    .where(eq(connectorCredentials.workspaceId, workspaceId));
  const out: Partial<Record<Provider, ProviderToken>> = {};
  for (const row of rows) {
    const provider = row.provider as Provider;
    try {
      out[provider] = {
        token: await decryptSecret(row.accessToken),
        config: (row.config as Record<string, unknown> | null) ?? null,
        decryptError: false,
      };
    } catch {
      out[provider] = { token: "", config: (row.config as Record<string, unknown> | null) ?? null, decryptError: true };
    }
  }
  return out;
}

export async function captureProjectSnapshot(projectId: string, options?: { inspectionRef?: string | null }): Promise<CaptureResult | FailedCapture> {
  const project = (await db.select().from(projects).where(eq(projects.id, projectId)).limit(1))[0];
  if (!project) return { ok: false, code: "no_project", error: "Project not found." };

  const blueprint = await getLatestBlueprint(projectId);
  const tokens = await getProviderTokens(project.workspaceId);

  const repo = project.repoUrl ? GitHubRepoUrlSchema.safeParse(project.repoUrl) : null;
  const repoParsed = repo?.success ? repo.data : null;
  if (!repoParsed) {
    return { ok: false, code: "no_repo", error: "This project has no repository URL." };
  }

  // GitHub: the required base of an As-Built capture. No commits -> no capture.
  if (!tokens.github) return { ok: false, code: "not_connected", error: "Connect GitHub first." };
  if (tokens.github.decryptError) {
    return { ok: false, code: "no_key", error: "Credentials encryption key is not configured." };
  }

  // The source is decided by the caller's explicit ref, and it is the one thing
  // that separates canonical production state from a request-scoped inspection.
  // No ref -> production/default. A ref -> exactly that ref. There is no
  // fallback: an invalid ref fails in the GitHub fetch below and no snapshot,
  // deviation, or violation is written.
  const inspectionRef = options?.inspectionRef?.trim() || null;
  const source: SnapshotSource = inspectionRef ? "inspection" : "production";

  let commitRows: NormalizedCommit[] = [];
  let foundationEvidence: FoundationEvidence | null = null;
  try {
    // Determine target ref: inspectionRef (explicit) takes precedence over production/default.
    // Canonical production = default branch when no inspection ref provided.
    let targetRef: string | undefined;
    let targetBranchLabel: string | undefined;
    if (inspectionRef) {
      targetRef = inspectionRef;
      targetBranchLabel = inspectionRef;
    } else {
      try {
        targetRef = await resolveDefaultBranch(tokens.github.token, repoParsed);
        targetBranchLabel = targetRef;
      } catch {
        targetRef = undefined;
        targetBranchLabel = undefined;
      }
    }
    const raw = await githubConnector.fetchData({
      repo: repoParsed,
      accessToken: tokens.github.token,
      perPage: FOUNDATION_COMMIT_WINDOW,
      sha: targetRef,
      branch: targetBranchLabel,
    });
    const normalized = githubConnector.normalize(raw);
    commitRows = normalized.commits ?? [];

    // One shared evidence build (docs/20 Group A step 2). Detail failures are
    // tolerated like any other enrichment: the commit list is still captured,
    // and the affected commits are reported as unexamined rather than clean.
    foundationEvidence = await buildFoundationEvidence(commitRows, (sha) =>
      fetchGitHubCommitDetail(tokens.github!.token, repoParsed, sha),
    );
    commitRows = commitRows.map((c) => {
      const files = foundationEvidence?.changedFilesBySha.get(c.sha);
      return files ? { ...c, changed_files: files } : c;
    });

    // Only a production capture writes the project-wide normalized commit list.
    // The commits table has no source discriminator, so an inspection capture
    // keeps its commits in its own snapshot metadata: an unmerged branch's
    // commits can never appear as production history (docs/14 #105).
    if (source === "production") {
      await upsertCommits(projectId, commitRows);
    }
  } catch (err) {
    // Total failure: never record a snapshot that looks like a successful
    // capture when the GitHub data (the base of As-Built) was not obtained.
    return { ok: false, code: "github_error", error: friendlyProviderMessage(err, { provider: "github" }) };
  }

  const unavailable: string[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  let deploymentRows: NormalizedDeployment[] = [];
  let liveDeployment: NormalizedDeployment | null = null;
  let errorRows: NormalizedErrorGroup[] = [];

  // Deployments and runtime errors are production-only, project-scoped facts:
  // their tables carry no source discriminator either. An inspection capture is
  // about a ref's commits and files, so it neither reads nor writes them.
  if (source === "production") {
    // Vercel: enrichment. Keep successful data when it fails, flag partial.
    if (tokens.vercel?.token && !tokens.vercel.decryptError) {
      const cfg = tokens.vercel.config ?? {};
      const teamId = typeof cfg.teamId === "string" ? cfg.teamId : undefined;
      const projectIdCfg = typeof cfg.projectId === "string" ? cfg.projectId : undefined;
      try {
        const raw = await vercelConnector.fetchData({ accessToken: tokens.vercel.token, teamId, projectId: projectIdCfg, perPage: 20 });
        deploymentRows = vercelConnector.normalize(raw).deployments ?? [];
        await upsertDeployments(projectId, deploymentRows);
        const prod = deploymentRows
          .filter((d) => d.environment === "production" && d.state === "READY")
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        liveDeployment = prod[0] ?? null;
      } catch {
        unavailable.push("Vercel");
      }
    } else if (tokens.vercel?.decryptError) {
      unavailable.push("Vercel");
    }

    // Sentry: enrichment. Keep successful data when it fails, flag partial.
    // Fix 3: preserve safe diagnostics (provider, operation, HTTP status, message)
    // instead of flattening every failure into just "Sentry unavailable".
    if (tokens.sentry?.token && !tokens.sentry.decryptError) {
      const cfg = tokens.sentry.config ?? {};
      const org = typeof cfg.org === "string" ? cfg.org : undefined;
      const projectCfg = typeof cfg.project === "string" ? cfg.project : undefined;
      if (org && projectCfg) {
        let operation = "fetchData";
        try {
          const raw = await sentryConnector.fetchData({ accessToken: tokens.sentry.token, org, project: projectCfg });
          operation = "normalize";
          errorRows = sentryConnector.normalize(raw).errorGroups ?? [];
          operation = "upsertErrorGroups";
          await upsertErrorGroups(projectId, errorRows);
        } catch (err) {
          unavailable.push("Sentry");
          diagnostics.push(providerDiagnostic(err, { provider: "sentry", operation }));
        }
      }
    } else if (tokens.sentry?.decryptError) {
      unavailable.push("Sentry");
      diagnostics.push({
        provider: "Sentry",
        operation: "decryptCredential",
        status: null,
        message: "The stored Sentry credential could not be decrypted.",
        capturedAt: new Date().toISOString(),
      });
    }
  }

  // Prefer the full commit SHA when the deployment ref is a short form.
  const deploymentCommitSha = liveDeployment?.commitSha || commitRows[0]?.sha || "";
  const matchedCommit = commitRows.find((c) => shaMatches(c.sha, deploymentCommitSha));
  const commitSha = matchedCommit?.sha || deploymentCommitSha;
  const deploymentId = liveDeployment?.id ?? null;

  const [snapshot] = await db
    .insert(snapshots)
    .values({
      projectId,
      commitSha,
      deploymentId,
      source,
      sourceRef: inspectionRef,
      metadata: {
        source,
        inspectionRef,
        deployments: deploymentRows,
        errorGroups: errorRows,
        commits: commitRows.slice(0, 25),
      },
    })
    .returning();

  let deviation: number | null = null;
  let deviationId: string | null = null;
  let band: DeviationBand | null = null;
  const comparisonMessages =
    liveDeployment && commitRows.some((c) => shaMatches(c.sha, liveDeployment.commitSha))
      ? [commitRows.find((c) => shaMatches(c.sha, liveDeployment.commitSha))!.message]
      : commitRows.map((c) => c.message);
  if (blueprint && comparisonMessages.length > 0 && comparisonMessages[0]) {
    const { score, method } = await computeDeviation(blueprint.content, comparisonMessages);
    if (score !== null) {
      deviation = score;
      band = deviationBand(score, method);
      const [deviationRow] = await db
        .insert(deviations)
        .values({ snapshotId: snapshot.id, score, thresholdExceeded: band === "major", method })
        .returning();
      deviationId = deviationRow.id;
    }
  }

  // Foundation is evaluated per source.
  //
  // Production keeps the repository-wide detection, canonical persistence, and
  // resolution pass exactly as before.
  //
  // Inspection evaluates only the selected ref's commit window and writes
  // nothing canonical: the result is stored on the inspection snapshot. An
  // inspection therefore can never open, resolve, or re-anchor a production
  // violation, which preserves the one-open-violation-per-rule lifecycle and
  // the resolution architecture untouched (docs/14 #105).
  let foundation: FoundationScanResult;
  if (source === "production") {
    // Foundation reads the whole repository here, so the resolved repo and the
    // already-decrypted token are handed over. Without them detection would fall
    // back to the default branch's commit window and could not see a breach that
    // lives only on another branch - which is the entire reason detection became
    // repository-wide. `sync.ts` already passed both.
    foundation = await scanFoundationSafely(
      projectId,
      foundationEvidence?.scannableCommits ?? [],
      snapshot.id,
      tokens.github.token && repoParsed
        ? { accessToken: tokens.github.token, repo: { owner: repoParsed.owner, repo: repoParsed.repo } }
        : undefined,
    );
  } else {
    const inspection = await evaluateInspectionFoundation(projectId, foundationEvidence?.scannableCommits ?? []);
    foundation = inspection.result;
    await db
      .update(snapshots)
      .set({
        metadata: {
          ...(snapshot.metadata as Record<string, unknown>),
          foundation: inspection.violations,
        },
      })
      .where(eq(snapshots.id, snapshot.id));
  }

  return {
    ok: true,
    snapshotId: snapshot.id,
    commitSha,
    deploymentId,
    deviation,
    deviationId,
    band,
    commits: commitRows.length,
    partial: unavailable.length > 0,
    unavailable,
    diagnostics,
    foundation,
    source,
    inspectionRef,
    ...(foundationEvidence && foundationEvidence.detailFailures.length > 0
      ? { foundationEvidenceGaps: foundationEvidence.detailFailures.map((f) => f.sha) }
      : {}),
  };
}

/** A compact, serializable inspection Foundation violation for snapshot metadata. */
export interface InspectionFoundationViolation {
  rule: string;
  verdict: string;
  method: string;
  summary: string;
  matchedFiles: string[];
  commitSha: string | null;
}

/**
 * Evaluate Foundation for an inspection source without touching canonical state.
 *
 * Production detection is repository-wide and owns a persistence lifecycle;
 * inspection must not, or an inspection could open, resolve, or re-anchor a
 * production violation. So this evaluates only the selected ref's commit window
 * and returns the result for the snapshot, never writing `foundation_violations`.
 */
async function evaluateInspectionFoundation(
  projectId: string,
  commits: ScannableCommit[],
): Promise<{ result: FoundationScanResult; violations: InspectionFoundationViolation[] }> {
  try {
    const results = await evaluateFoundationRules(projectId, commits, { ai: true });
    const violations = results
      .filter((r) => r.verdict === "violated")
      .map((r) => ({
        rule: r.rule,
        verdict: r.verdict,
        method: r.method,
        summary: r.summary,
        matchedFiles: r.evidence.matchedFiles ?? [],
        commitSha: r.evidence.commitSha || null,
      }));
    return { result: { ok: true, violations: violations.length }, violations };
  } catch (error) {
    return {
      result: {
        ok: false,
        violations: 0,
        error: { phase: "evaluate", message: safeFailureMessage(error, "unknown Foundation failure") },
      },
      violations: [],
    };
  }
}

/** Latest stored production snapshot per project (the canonical As-Built). */
export async function getLatestSnapshotRow(projectId: string) {
  const rows = await db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.projectId, projectId), eq(snapshots.source, "production")))
    .orderBy(desc(snapshots.capturedAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Inspection snapshots for one explicit ref, newest first. Inspection reads
 * only: canonical readers never call this, so an inspection capture cannot
 * masquerade as production state.
 */
export async function getInspectionSnapshotRows(projectId: string, sourceRef: string, limit = 8) {
  return db
    .select()
    .from(snapshots)
    .where(
      and(
        eq(snapshots.projectId, projectId),
        eq(snapshots.source, "inspection"),
        eq(snapshots.sourceRef, sourceRef),
      ),
    )
    .orderBy(desc(snapshots.capturedAt))
    .limit(limit);
}