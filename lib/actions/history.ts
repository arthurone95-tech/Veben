"use server";

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  commits as commitsTable,
  foundationViolations,
  inspections,
  deviations,
  snapshots,
  revisions,
  blueprints,
} from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";

export interface HistoryEvent {
  id: string;
  type: "revision" | "inspection" | "deviation" | "foundation" | "commit";
  title: string;
  description: string;
  timestamp: string; // ISO timestamp
  projectId: string;
  // Type-specific data
  revisionData?: {
    version: number;
    reason: string;
    previousContent: string;
    newContent: string;
  };
  inspectionData?: {
    source: string;
    commitSha: string | null;
    resolved: boolean;
    deviationId: string | null;
  };
  deviationData?: {
    score: number;
    band: DeviationBand;
    thresholdExceeded: boolean;
    snapshotId: string;
  };
  foundationData?: {
    rule: string;
    commitSha: string;
    verdict: string;
    method: string;
    summary: string;
    status: string;
  };
  commitData?: {
    sha: string;
    message: string;
    author: string;
    branch: string;
    committedAt: string;
  };
}

/**
 * Get unified history for a project, combining all types of events.
 */
export async function getProjectHistoryAction(
  projectId: string,
  limit = 50
): Promise<HistoryEvent[]> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return [];

  // Fetch all history types in parallel
  const [
    revisionRows,
    inspectionRows,
    deviationRows,
    foundationViolationRows,
    commitRows,
  ] = await Promise.all([
    // Get revisions (blueprint changes)
    db
      .select({
        id: revisions.id,
        reason: revisions.reason,
        previousContent: revisions.previousContent,
        newContent: revisions.newContent,
        createdAt: revisions.createdAt,
        version: blueprints.version,
      })
      .from(revisions)
      .innerJoin(blueprints, eq(blueprints.id, revisions.blueprintId))
      .where(eq(blueprints.projectId, projectId))
      .orderBy(desc(revisions.createdAt))
      .limit(limit),

    // Get inspections
    db
      .select({
        id: inspections.id,
        source: inspections.source,
        commitSha: inspections.commitSha,
        resolved: inspections.resolved,
        deviationId: inspections.deviationId,
        createdAt: inspections.createdAt,
      })
      .from(inspections)
      .where(eq(inspections.projectId, projectId))
      .orderBy(desc(inspections.createdAt))
      .limit(limit),

    // Get deviations (from snapshots)
    db
      .select({
        id: deviations.id,
        score: deviations.score,
        thresholdExceeded: deviations.thresholdExceeded,
        method: deviations.method,
        capturedAt: snapshots.capturedAt,
        snapshotId: snapshots.id,
      })
      .from(deviations)
      .innerJoin(snapshots, eq(snapshots.id, deviations.snapshotId))
      .where(eq(snapshots.projectId, projectId))
      .orderBy(desc(snapshots.capturedAt))
      .limit(limit),

    // Get foundation violations
    db
      .select({
        id: foundationViolations.id,
        rule: foundationViolations.rule,
        commitSha: foundationViolations.commitSha,
        verdict: foundationViolations.verdict,
        method: foundationViolations.method,
        summary: foundationViolations.summary,
        status: foundationViolations.status,
        createdAt: foundationViolations.createdAt,
      })
      .from(foundationViolations)
      .where(
        and(
          eq(foundationViolations.projectId, projectId),
          eq(foundationViolations.status, "open"),
        )
      )
      .orderBy(desc(foundationViolations.createdAt))
      .limit(limit),

    // Get commits
    db
      .select({
        id: commitsTable.id,
        sha: commitsTable.sha,
        message: commitsTable.message,
        author: commitsTable.author,
        branch: commitsTable.branch,
        committedAt: commitsTable.committedAt,
      })
      .from(commitsTable)
      .where(eq(commitsTable.projectId, projectId))
      .orderBy(desc(commitsTable.committedAt))
      .limit(limit),
  ]);

  // Convert to unified history events
  const historyEvents: HistoryEvent[] = [];

  // Add revisions
  revisionRows.forEach((row) => {
    historyEvents.push({
      id: row.id,
      type: "revision",
      title: "Blueprint updated",
      description: row.reason,
      timestamp: row.createdAt.toISOString(),
      projectId,
      revisionData: {
        version: row.version,
        reason: row.reason,
        previousContent: row.previousContent,
        newContent: row.newContent,
      },
    });
  });

  // Add inspections
  inspectionRows.forEach((row) => {
    historyEvents.push({
      id: row.id,
      type: "inspection",
      title: `Inspection: ${row.source}`,
      description: row.resolved ? "Resolved" : "Open",
      timestamp: row.createdAt.toISOString(),
      projectId,
      inspectionData: {
        source: row.source,
        commitSha: row.commitSha,
        resolved: row.resolved,
        deviationId: row.deviationId,
      },
    });
  });

  // Add deviations
  deviationRows.forEach((row) => {
    const band = deviationBand(row.score, row.method === "embeddings" ? "embeddings" : "lexical");
    historyEvents.push({
      id: row.id,
      type: "deviation",
      title: `Deviation score: ${Math.round(row.score * 100)}%`,
      description: band,
      timestamp: row.capturedAt.toISOString(),
      projectId,
      deviationData: {
        score: row.score,
        band,
        thresholdExceeded: row.thresholdExceeded,
        snapshotId: row.snapshotId,
      },
    });
  });

  // Add foundation violations
  foundationViolationRows.forEach((row) => {
    historyEvents.push({
      id: row.id,
      type: "foundation",
      title: `Foundation violation: ${row.rule}`,
      description: row.summary || `Rule "${row.rule}" ${row.status === "satisfied" ? "satisfied" : "breached"}.`,
      timestamp: row.createdAt.toISOString(),
      projectId,
      foundationData: {
        rule: row.rule,
        commitSha: row.commitSha,
        verdict: row.verdict,
        method: row.method,
        summary: row.summary ?? "",
        status: row.status,
      },
    });
  });

  // Add commits
  commitRows.forEach((row) => {
    historyEvents.push({
      id: row.id,
      type: "commit",
      title: `Commit: ${row.sha.slice(0, 7)}`,
      description: row.message,
      timestamp: row.committedAt.toISOString(),
      projectId,
      commitData: {
        sha: row.sha,
        message: row.message,
        author: row.author,
        branch: row.branch,
        committedAt: row.committedAt.toISOString(),
      },
    });
  });

  // Sort by timestamp (newest first)
  historyEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // Limit to requested amount
  return historyEvents.slice(0, limit);
}