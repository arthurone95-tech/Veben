"use server";

import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commits, connectorCredentials, deployments, deviations, errorGroups, foundations, foundationViolations, inspections, snapshots } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { listRepositoryBranches } from "@/lib/connectors/github";
import { decryptSecret } from "@/lib/connectors/credentials";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { captureProjectSnapshot, getInspectionSnapshotRows, getLatestSnapshotRow } from "@/lib/engine/capture";
import { createInspectionRecord } from "@/lib/engine/inspect";
import { buildTrace, type TraceNode } from "@/lib/engine/trace";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";
import {
  buildAsBuiltSnapshotRows,
  type AsBuiltSnapshotRow,
} from "@/lib/utils/as-built-snapshots";
import { commitsFromSnapshotMetadata } from "@/lib/utils/snapshot-commits";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

export interface AsBuiltView {
  /** Which source this view is reading (docs/14 #105). */
  source: "production" | "inspection";
  /** The selected inspection ref, when `source` is inspection. */
  inspectionRef: string | null;
  capture: {
    at: string;
    commitSha: string;
    deploymentUrl: string | null;
    deployed: boolean;
    state: string;
    environment: string | null;
    deployedAt: string | null;
    deviation: number | null;
    deviationId: string | null;
    band: DeviationBand | null;
  } | null;
  snapshots: AsBuiltSnapshotRow[];
  commits: {
    sha: string;
    message: string;
    author: string;
    at: string;
    branch: string;
    changedFiles: string[];
  }[];
  deployments: {
    externalId: string;
    state: string;
    environment: string | null;
    url: string | null;
    commitSha: string | null;
    deployedAt: string | null;
  }[];
  errorGroups: {
    id: string;
    title: string;
    level: string | null;
    eventCount: number;
    release: string | null;
    status: string | null;
    permalink: string | null;
    lastSeenAt: string | null;
  }[];
  /** Open Foundation violations attached to the latest capture (docs/16 §5). */
  foundationBreaches: number;
}

/**
 * As-Built panel data (docs/15 §3.2), authorized per user.
 *
 * Production reads the canonical source only. When an explicit `inspectionRef`
 * is given, the panel reads that ref's inspection capture instead, so an
 * inspection can be reviewed without ever becoming the project's production
 * state (docs/14 #105).
 */
export async function getAsBuiltAction(
  projectId: string,
  options?: { inspectionRef?: string | null },
): Promise<AsBuiltView | null> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;

  const inspectionRef = options?.inspectionRef?.trim() || null;
  if (inspectionRef) return getInspectionAsBuiltView(projectId, inspectionRef);

  const snapshotRows = await db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.projectId, projectId), eq(snapshots.source, "production")))
    .orderBy(desc(snapshots.capturedAt))
    .limit(8);

  const snapshotIds = snapshotRows.map((s) => s.id);
  const [devRows, deploymentPool] = await Promise.all([
    snapshotIds.length > 0
      ? db.select().from(deviations).where(inArray(deviations.snapshotId, snapshotIds)).orderBy(desc(deviations.id))
      : [],
    db.select().from(deployments).where(eq(deployments.projectId, projectId)).orderBy(desc(deployments.deployedAt)).limit(50),
  ]);
  // A deployment is linked to a snapshot through its commit (full or short
  // SHA), never through the possibly-stale deploymentId stored on the snapshot.
  const snapshotsView = buildAsBuiltSnapshotRows(snapshotRows, devRows, deploymentPool);
  const live = snapshotsView[0] ?? null;

  const [commitRows, errorRows] = await Promise.all([
    db.select().from(commits).where(eq(commits.projectId, projectId)).orderBy(desc(commits.committedAt)).limit(10),
    db.select().from(errorGroups).where(eq(errorGroups.projectId, projectId)).orderBy(desc(errorGroups.lastSeenAt)).limit(10),
  ]);

  // Open Foundation breaches for the project. Breaches persist across
  // snapshots until the rule is satisfied, so no snapshot filter is applied.
  // A paused rule's breach is parked and is not reported as a live breach
  // (docs/20 Group A step 6). Inspection captures never write this table, so
  // this count is production-only by construction.
  const breachRows = await db
    .select({ id: foundationViolations.id })
    .from(foundationViolations)
    .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.status, "open"),
        or(eq(foundations.isActive, true), isNull(foundationViolations.foundationId)),
      ),
    )
    .limit(50);

  return {
    source: "production",
    inspectionRef: null,
    capture: live
      ? {
          at: live.capturedAt,
          commitSha: live.commitSha,
          deploymentUrl: live.url,
          deployed: live.deployed,
          state: live.state,
          environment: live.environment,
          deployedAt: live.deployedAt,
          deviation: live.deviation,
          deviationId: live.deviationId,
          band: live.band,
        }
      : null,
    snapshots: snapshotsView,
    commits: normalizedCommits(commitRows, snapshotRows[0]?.metadata),
    deployments: deploymentPool.slice(0, 6).map((d) => ({
      externalId: d.externalId,
      state: d.state,
      environment: d.environment,
      url: d.url,
      commitSha: d.commitSha,
      deployedAt: d.deployedAt ? d.deployedAt.toISOString() : null,
    })),
    errorGroups: errorRows.map((g) => ({
      id: g.id,
      title: g.title,
      level: g.level,
      eventCount: g.eventCount,
      release: g.release,
      status: g.status,
      permalink: g.permalink,
      lastSeenAt: g.lastSeenAt ? g.lastSeenAt.toISOString() : null,
    })),
    foundationBreaches: breachRows.length,
  };
}

/**
 * Inspection As-Built: the selected ref's own capture, and nothing canonical.
 *
 * Commits and Foundation results live in the inspection snapshot's metadata
 * (inspection never writes the project-wide commits or violation tables), and
 * deployments/errors are production concepts the inspection does not have.
 */
async function getInspectionAsBuiltView(projectId: string, inspectionRef: string): Promise<AsBuiltView> {
  const snapshotRows = await getInspectionSnapshotRows(projectId, inspectionRef, 8);
  const snapshotIds = snapshotRows.map((s) => s.id);
  const devRows =
    snapshotIds.length > 0
      ? await db.select().from(deviations).where(inArray(deviations.snapshotId, snapshotIds)).orderBy(desc(deviations.id))
      : [];

  const snapshotsView = buildAsBuiltSnapshotRows(snapshotRows, devRows, []);
  const live = snapshotsView[0] ?? null;
  const metadata = snapshotRows[0]?.metadata;

  return {
    source: "inspection",
    inspectionRef,
    capture: live
      ? {
          at: live.capturedAt,
          commitSha: live.commitSha,
          deploymentUrl: live.url,
          deployed: live.deployed,
          state: live.state,
          environment: live.environment,
          deployedAt: live.deployedAt,
          deviation: live.deviation,
          deviationId: live.deviationId,
          band: live.band,
        }
      : null,
    snapshots: snapshotsView,
    commits: commitsFromSnapshotMetadata(metadata),
    deployments: [],
    errorGroups: [],
    foundationBreaches: inspectionViolationCount(metadata),
  };
}

/** Count the Foundation violations recorded on an inspection snapshot. */
function inspectionViolationCount(metadata: unknown): number {
  if (!metadata || typeof metadata !== "object") return 0;
  const list = (metadata as { foundation?: unknown }).foundation;
  return Array.isArray(list) ? list.length : 0;
}

/** Prefer normalized commits from the commits table; fall back to the latest
 * snapshot's metadata commits (populated by older Drift syncs) so Recent
 * Commits never shows a misleading empty state. */
function normalizedCommits(rows: (typeof commits.$inferSelect)[], metadata: unknown) {
  if (rows.length > 0) {
    return rows.map((c) => ({
      sha: c.sha,
      message: c.message,
      author: c.author,
      at: c.committedAt.toISOString(),
      branch: c.branch,
      changedFiles: c.changedFiles ?? [],
    }));
  }
  return commitsFromSnapshotMetadata(metadata);
}

/** Start an As-Built capture + deviation run (authorized manual sync). */
export async function captureAsBuiltAction(projectId: string, options?: { inspectionRef?: string | null }) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  const failure = { ok: false as const, error: "Project not found." };
  if (!access) return failure;

  const result = await captureProjectSnapshot(projectId, { inspectionRef: options?.inspectionRef ?? null });
  if (!result.ok) {
    return { ok: false as const, code: result.code ?? "capture_failed", error: result.error ?? "Capture failed." };
  }

  await trackEvent(APP_EVENTS.ASBUILT_CAPTURE, { commits: result.commits ?? 0, partial: result.partial ?? false }, userId);
  revalidatePath("/as-built");
  revalidatePath("/drift");
  return {
    ok: true as const,
    commitSha: result.commitSha,
    band: result.band ?? null,
    deviation: result.deviation ?? null,
    commits: result.commits ?? 0,
    partial: result.partial ?? false,
    unavailable: result.unavailable ?? [],
    source: result.source ?? "production",
    inspectionRef: result.inspectionRef ?? null,
    foundation: result.foundation ?? null,
  };
}

export interface BranchListResult {
  branches: string[];
  /** False when GitHub has more branches than the listing reads in one pass. */
  complete: boolean;
  /** Safe explanation when the list is partial, otherwise null. */
  detail: string | null;
}

/**
 * The branch/ref options a Ref Capture can target, read from the connected
 * repository (not hardcoded). Credentials are decrypted server-side and never
 * leave this action; the browser only receives branch names.
 */
export async function listProjectBranchesAction(
  projectId: string,
): Promise<({ ok: true } & BranchListResult) | { ok: false; error: string }> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false, error: "Project not found." };

  const repoUrl = access.project.repoUrl;
  if (!repoUrl) return { ok: false, error: "This project has no repository URL." };
  const repo = GitHubRepoUrlSchema.safeParse(repoUrl);
  if (!repo.success) return { ok: false, error: "Repository URL is not a GitHub URL." };

  const creds = await db
    .select()
    .from(connectorCredentials)
    .where(
      and(
        eq(connectorCredentials.workspaceId, access.workspaceId),
        eq(connectorCredentials.provider, "github"),
      ),
    )
    .limit(1);
  if (!creds[0]) return { ok: false, error: "Connect GitHub first." };

  let token: string;
  try {
    token = await decryptSecret(creds[0].accessToken);
  } catch {
    return { ok: false, error: "Credentials encryption key is not configured." };
  }

  try {
    const listing = await listRepositoryBranches(token, repo.data);
    return {
      ok: true,
      branches: listing.branches.map((b) => b.name),
      complete: listing.complete,
      detail: listing.detail,
    };
  } catch {
    return { ok: false, error: "The branch list could not be read." };
  }
}

/** Build a causal trace for the given project / deviation (authorized). */
export async function getInspectTraceAction(projectId: string, deviationId?: string | null) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;
  return buildTrace(projectId, deviationId);
}

/** Create an Inspection for a deviation (the "Inspect" action). */
export async function createInspectionAction(
  projectId: string,
  deviationId?: string | null,
  commitSha?: string | null,
) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false as const, error: "Project not found." };

  const { trace, inspection } = await createInspectionRecord(projectId, deviationId, "drift", commitSha);
  if (!inspection || !trace) return { ok: false as const, error: "Cannot build a trace for this project." };

  revalidatePath("/as-built");
  revalidatePath("/drift");
  return {
    ok: true as const,
    inspection,
    trace: { nodes: trace.nodes, commitSha: trace.commitSha, deviationId: trace.deviationId },
  };
}

/** Full detail of a stored inspection (trace graph + status). */
export async function getInspectionAction(inspectionId: string) {
  const userId = await requireUserId();
  const row = (await db.select().from(inspections).where(eq(inspections.id, inspectionId)).limit(1))[0];
  if (!row || !row.projectId) return null;
  const access = await getProjectWithAccess(userId, row.projectId);
  if (!access) return null;

  return {
    id: row.id,
    projectId: row.projectId,
    source: row.source,
    commitSha: row.commitSha,
    resolved: row.resolved,
    resolvedReason: row.resolvedReason,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    nodes: ((row.traceGraph as { nodes?: unknown } | null)?.nodes ?? []) as TraceNode[],
    reasoning: ((row.traceGraph as { reasoning?: unknown } | null)?.reasoning ?? null) as
      | { text: string; attachedAt: string }
      | null,
  };
}

export interface InspectionPageView {
  id: string;
  projectId: string | null;
  source: string;
  commitSha: string | null;
  resolved: boolean;
  resolvedReason: string | null;
  resolvedAt: string | null;
  createdAt: string;
  nodes: TraceNode[];
  reasoning: { text: string; attachedAt: string } | null;
  commit: { sha: string; message: string; author: string } | null;
}

/** Full detail of a stored inspection for the dedicated inspect page
 *  (/drift/inspect), including the linked commit for the hero. */
export async function getInspectionPageAction(
  projectId: string,
  inspectionId: string,
): Promise<InspectionPageView | null> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;

  const row = (
    await db
      .select()
      .from(inspections)
      .where(and(eq(inspections.id, inspectionId), eq(inspections.projectId, projectId)))
      .limit(1)
  )[0];
  if (!row) return null;

  const commitRow = row.commitSha
    ? (await db.select().from(commits).where(eq(commits.sha, row.commitSha)).limit(1))[0]
    : null;

  return {
    id: row.id,
    projectId: row.projectId,
    source: row.source,
    commitSha: row.commitSha,
    resolved: row.resolved,
    resolvedReason: row.resolvedReason,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    nodes: ((row.traceGraph as { nodes?: unknown } | null)?.nodes ?? []) as TraceNode[],
    reasoning: ((row.traceGraph as { reasoning?: unknown } | null)?.reasoning ?? null) as
      | { text: string; attachedAt: string }
      | null,
    commit: commitRow
      ? { sha: commitRow.sha, message: commitRow.message, author: commitRow.author }
      : null,
  };
}

/** Attach optional manual prompt/reasoning evidence to an inspection. */
export async function attachPromptEvidenceAction(inspectionId: string, evidence: string) {
  const userId = await requireUserId();
  const row = (await db.select().from(inspections).where(eq(inspections.id, inspectionId)).limit(1))[0];
  if (!row || !row.projectId) return { ok: false as const, error: "Inspection not found." };
  const access = await getProjectWithAccess(userId, row.projectId);
  if (!access) return { ok: false as const, error: "Project not found." };

  const current = (row.traceGraph as Record<string, unknown> | null) ?? {};
  const next = {
    ...current,
    reasoning: { text: evidence, attachedAt: new Date().toISOString() } as object,
  };
  await db.update(inspections).set({ traceGraph: next as unknown as object }).where(eq(inspections.id, inspectionId));
  revalidatePath("/as-built");
  return { ok: true as const };
}

/** Mark an inspection resolved with a reason. */
export async function resolveInspectionAction(inspectionId: string, reason: string) {
  const userId = await requireUserId();
  const row = (await db.select().from(inspections).where(eq(inspections.id, inspectionId)).limit(1))[0];
  if (!row || !row.projectId) return { ok: false as const, error: "Inspection not found." };
  const access = await getProjectWithAccess(userId, row.projectId);
  if (!access) return { ok: false as const, error: "Project not found." };

  await db
    .update(inspections)
    .set({ resolved: true, resolvedReason: reason, resolvedAt: new Date() })
    .where(eq(inspections.id, inspectionId));
  await trackEvent(APP_EVENTS.INSPECTION_RESOLVED, {}, userId);
  revalidatePath("/as-built");
  return { ok: true as const };
}

export interface InspectionRow {
  id: string;
  status: "open" | "resolved";
  source: string;
  commitSha: string | null;
  deviationId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** Inspection history for the Inspect panel (authorized). */
export async function listInspectionsAction(projectId: string): Promise<InspectionRow[]> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return [];

  const rows = await db
    .select()
    .from(inspections)
    .where(eq(inspections.projectId, projectId))
    .orderBy(desc(inspections.createdAt))
    .limit(25);

  return rows.map((r) => ({
    id: r.id,
    status: r.resolved ? "resolved" : "open",
    source: r.source,
    commitSha: r.commitSha,
    deviationId: r.deviationId,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
  }));
}

/** Latest snapshot's deviation band for a project (used by Inspect tiles). */
export async function getLatestBandAction(projectId: string): Promise<DeviationBand | null> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;
  const live = await getLatestSnapshotRow(projectId);
  if (!live) return null;
  const row = (
    await db.select().from(deviations).where(eq(deviations.snapshotId, live.id)).orderBy(desc(deviations.id)).limit(1)
  )[0];
  return row ? deviationBand(row.score, row.method === "embeddings" ? "embeddings" : "lexical") : null;
}