"use server";

import { and, count, desc, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commits as commitsTable, connectorCredentials, deviations, foundations, foundationViolations, snapshots } from "@/lib/db/schema";
import type { FoundationScanResult } from "@/lib/engine/foundation";
import type { FoundationMethod, FoundationVerdict } from "@/lib/engine/foundation-evaluators";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { captureProjectSnapshot } from "@/lib/engine/capture";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";
import { deviationForMessages } from "@/lib/engine/deviation-v2";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

export interface DriftPoint {
  at: string;
  score: number;
  band: DeviationBand;
}

export interface CommitRow {
  sha: string;
  message: string;
  author: string;
  timestamp: string;
  /** Per-commit alignment band, computed server-side with the active method. */
  band: "aligned" | "minor" | "major" | "none";
}

/**
 * How many open Foundation violations the Drift dashboard card shows inline.
 * The card is a compact summary; the full list lives on the dedicated
 * Foundation Violations page, which is never capped. The dashboard only
 * advertises that page when the real total exceeds this, so a violation is
 * never silently hidden.
 *
 * Module-private: a "use server" file may only export async functions, and the
 * UI derives everything it needs from the returned `violationsTotal`.
 */
const DRIFT_VIOLATION_PREVIEW = 8;

export interface FoundationViolationView {
  id: string;
  rule: string;
  verdict: FoundationVerdict;
  method: FoundationMethod;
  summary: string;
  matchedFiles: string[];
  commitSha: string | null;
  commitMessage: string | null;
  /**
   * The commit that first breached the rule, when the scan could establish it.
   *
   * Present so the compact card can label the commit it shows instead of
   * implying the latest observed commit is the breaching one: `commitSha` is
   * the newest commit that still breaches, which after a fix-in-progress is a
   * different commit from the one that introduced the breach.
   */
  firstCommitSha: string | null;
  createdAt: string;
}

export interface DriftView {
  latestScore: number | null;
  band: DeviationBand | null;
  thresholdExceeded: boolean;
  latestDeviationId: string | null;
  history: DriftPoint[];
  commits: CommitRow[];
  blueprintVersion: number | null;
  blueprintContent: string | null;
  githubConnected: boolean;
  /** Which deviation measure is active ("embeddings" vs lexical fallback). */
  deviationMethod: "embeddings" | "lexical";
  /** Compact list for the dashboard card, capped at DRIFT_VIOLATION_PREVIEW. */
  violations: FoundationViolationView[];
  /**
   * Distinct open violations for the project, counted independently of the
   * commit join so duplicated join rows can never inflate it. Drives the
   * "See all violations" action.
   */
  violationsTotal: number;
}

type SyncErrorCode =
  | "unauthorized"
  | "no_blueprint"
  | "no_repo"
  | "not_connected"
  | "no_key"
  | "no_data"
  | "github_error";

/**
 * Manual GitHub sync (docs/07 POST /api/connectors/github/sync).
 *
 * Sync is the Deviation-first entry point: it keeps the locked-Blueprint guard
 * that Capture Now does not require. The capture itself is delegated to the one
 * canonical production engine (`captureProjectSnapshot`), so GitHub fetching,
 * commit evidence, commit persistence, snapshot creation, Deviation
 * calculation, and the Foundation scan all live in a single implementation
 * shared with As-Built, cron, and webhooks.
 */
export async function syncProjectAction(
  projectId: string,
): Promise<
  | { ok: true; deviation: number; band: DeviationBand; commits: number; foundation: FoundationScanResult }
  | { ok: false; code: SyncErrorCode; error: string }
> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  const blueprint = await getLatestBlueprint(projectId);
  if (!blueprint) return { ok: false, code: "no_blueprint", error: "Lock your Blueprint first." };

  const result = await captureProjectSnapshot(projectId);
  if (!result.ok) {
    return { ok: false, code: syncErrorCode(result.code), error: result.error ?? "Capture failed." };
  }

  // Sync is a Deviation run, so a capture that could not produce a score (for
  // example, no commit messages to compare) is reported as no_data rather than
  // as a successful sync.
  if (result.deviation === null || result.deviation === undefined || !result.band) {
    return { ok: false, code: "no_data", error: "No commit messages to compare." };
  }

  await trackEvent(APP_EVENTS.GITHUB_SYNC, { commits: result.commits ?? 0 }, userId);
  revalidatePath("/drift");
  return {
    ok: true,
    deviation: result.deviation,
    band: result.band,
    commits: result.commits ?? 0,
    foundation: result.foundation ?? { ok: true, violations: 0 },
  };
}

/** Map the canonical engine's failure code onto the Drift action's vocabulary. */
function syncErrorCode(code: string | undefined): SyncErrorCode {
  switch (code) {
    case "no_repo":
    case "not_connected":
    case "no_key":
      return code;
    default:
      return "github_error";
  }
}

interface LatestDeviationRow {
  score: number;
  thresholdExceeded: boolean;
  method: string;
  capturedAt: Date;
  snapshotId: string;
}

function deviationMethodOf(value: unknown): "embeddings" | "lexical" {
  return value === "embeddings" ? "embeddings" : "lexical";
}

/** Dashboard data (docs/07 GET /projects/:id/deviations). */
export async function getDriftAction(projectId: string): Promise<DriftView> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  const empty: DriftView = {
    latestScore: null,
    band: null,
    thresholdExceeded: false,
    latestDeviationId: null,
    history: [],
    commits: [],
    blueprintVersion: null,
    blueprintContent: null,
    githubConnected: false,
    deviationMethod: "lexical",
    violations: [],
    violationsTotal: 0,
  };
  if (!access) return empty;

  const blueprint = await getLatestBlueprint(projectId);
  const connectionRows = await db
    .select({ provider: connectorCredentials.provider })
    .from(connectorCredentials)
    .where(eq(connectorCredentials.workspaceId, access.workspaceId));
  const githubConnected = connectionRows.some((c) => c.provider === "github");
  const latestRows: LatestDeviationRow[] = await db
    .select({
      score: deviations.score,
      thresholdExceeded: deviations.thresholdExceeded,
      method: deviations.method,
      capturedAt: snapshots.capturedAt,
      snapshotId: snapshots.id,
    })
    .from(deviations)
    .innerJoin(snapshots, eq(snapshots.id, deviations.snapshotId))
    .where(and(eq(snapshots.projectId, projectId), eq(snapshots.source, "production")))
    .orderBy(desc(snapshots.capturedAt))
    .limit(60);

  const history = latestRows
    .slice()
    .reverse()
    .map((r) => ({
      at: r.capturedAt.toISOString(),
      score: r.score,
      band: deviationBand(r.score, deviationMethodOf(r.method)),
    }));

  const latest = latestRows[0];
  const latestDeviationRow = latest
    ? (
        await db
          .select({ id: deviations.id })
          .from(deviations)
          .where(eq(deviations.snapshotId, latest.snapshotId))
          .orderBy(desc(deviations.id))
          .limit(1)
      )[0]
    : undefined;
  const latestSnapshot = latest
    ? await db.select().from(snapshots).where(eq(snapshots.id, latest.snapshotId)).limit(1)
    : [];
  const parsedCommits = parseCommits(metadataCommits(latestSnapshot[0]?.metadata));
  // Per-commit alignment must use the same method that produced the stored
  // headline score (M5 consistency fix: previously the dots always ran the
  // lexical heuristic client-side even when the headline was embeddings-based).
  const activeMethod = deviationMethodOf(latest?.method);
  let commits: CommitRow[] = parsedCommits.map((c) => ({ ...c, band: "none" }));
  if (blueprint && parsedCommits.length > 0) {
    const { scores } = await deviationForMessages(
      blueprint.content,
      parsedCommits.map((c) => c.message),
      activeMethod,
    );
    commits = parsedCommits.map((c, i) => ({ ...c, band: bandFromScore(scores[i] ?? null, activeMethod) }));
  }

  // A paused rule is parked, not satisfied: its open breach must stop being
  // reported as a live alert, but the row itself stays untouched (docs/20
  // Group A step 6). `foundation_id` is null only for superseded rows, which
  // are not `open`, so the OR keeps them harmless either way.
  const activeViolationWhere = and(
    eq(foundationViolations.projectId, projectId),
    eq(foundationViolations.status, "open"),
    or(
      eq(foundations.isActive, true),
      isNull(foundationViolations.foundationId),
    ),
  );

  // Compact preview for the dashboard card. The commit lookup is constrained
  // by BOTH sha and project_id: `commits` is unique on (project_id, sha), so a
  // bare sha join matched one row per project sharing the repository and
  // fanned a single violation out into duplicate cards. Distinct Foundation
  // rules are still separate rows here - the one-open-violation-per-rule
  // invariant lives in the persistence layer, not in this read.
  const violationRows = await db
    .select({
      id: foundationViolations.id,
      rule: foundationViolations.rule,
      verdict: foundationViolations.verdict,
      method: foundationViolations.method,
      summary: foundationViolations.summary,
      matchedFiles: foundationViolations.matchedFiles,
      commitSha: foundationViolations.commitSha,
      firstCommitSha: foundationViolations.firstCommitSha,
      commitMessage: commitsTable.message,
      createdAt: foundationViolations.createdAt,
    })
    .from(foundationViolations)
    .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
    .leftJoin(
      commitsTable,
      and(
        eq(commitsTable.sha, foundationViolations.commitSha),
        eq(commitsTable.projectId, foundationViolations.projectId),
      ),
    )
    .where(activeViolationWhere)
    .orderBy(desc(foundationViolations.createdAt))
    .limit(DRIFT_VIOLATION_PREVIEW);

  // Counted with its own un-joined query so the total is the number of
  // distinct open violations, never the number of joined rows.
  const [violationCountRow] = await db
    .select({ value: count() })
    .from(foundationViolations)
    .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
    .where(activeViolationWhere);
  const violationsTotal = Number(violationCountRow?.value ?? 0);

  // One card per violation row, whatever the join returns.
  const violations: FoundationViolationView[] = [
    ...new Map(violationRows.map((r) => [r.id, r])).values(),
  ].map((r) => ({
    id: r.id,
    rule: r.rule,
    verdict: (r.verdict ?? "violated") as FoundationVerdict,
    method: (r.method ?? "deterministic") as FoundationMethod,
    summary: r.summary ?? "",
    matchedFiles: Array.isArray(r.matchedFiles) ? (r.matchedFiles as string[]) : [],
    commitSha: r.commitSha || null,
    commitMessage: r.commitMessage || null,
    firstCommitSha: r.firstCommitSha || null,
    createdAt: r.createdAt.toISOString(),
  }));

  return {
    latestScore: latest?.score ?? null,
    band: latest ? deviationBand(latest.score, activeMethod) : null,
    thresholdExceeded: latest?.thresholdExceeded ?? false,
    latestDeviationId: latestDeviationRow?.id ?? null,
    history,
    commits,
    blueprintVersion: blueprint?.version ?? null,
    blueprintContent: blueprint?.content ?? null,
    githubConnected,
    deviationMethod: activeMethod,
    violations,
    violationsTotal,
  };
}

function bandFromScore(score: number | null, method: "lexical" | "embeddings"): CommitRow["band"] {
  if (score === null) return "none";
  const band = deviationBand(score, method);
  return band === "on-track" ? "aligned" : band;
}

function metadataCommits(metadata: unknown): unknown {
  if (!metadata || typeof metadata !== "object") return [];
  return ("commits" in metadata ? metadata.commits : []) ?? [];
}

function parseCommits(commits: unknown): CommitRow[] {
  if (!Array.isArray(commits)) return [];
  return commits
    .map((c) => c as { sha?: string; message?: string; author?: string; timestamp?: string | Date })
    .map((c) => ({
      sha: c.sha ?? "",
      message: c.message ?? "",
      author: c.author ?? "unknown",
      timestamp: c.timestamp instanceof Date ? c.timestamp.toISOString() : String(c.timestamp ?? ""),
      band: "none" as const,
    }));
}