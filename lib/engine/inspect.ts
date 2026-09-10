/**
 * Shared Inspection record creation (Phase 2 Inspect). Used both by the
 * manual "Inspect" server action and by webhook-triggered auto-inspections.
 * Contains no authorization logic — callers are responsible for it.
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { deviations, inspections } from "@/lib/db/schema";
import { deviationBand } from "@/lib/utils/deviation-band";
import { getLatestSnapshotRow } from "./capture";
import { buildTrace } from "./trace";

export async function createInspectionRecord(
  projectId: string,
  deviationId: string | null | undefined,
  source: string,
  commitSha?: string | null,
) {
  const trace = await buildTrace(projectId, deviationId, commitSha);
  if (!trace) return { trace: null, inspection: null };

  // Idempotency: an already-open inspection for the same deviation (or, when
  // no deviation exists, the same commit) is reopened instead of inserting a
  // duplicate record. Repeated "Inspect" clicks therefore never pile up rows.
  const openWhere = trace.deviationId
    ? and(
        eq(inspections.projectId, projectId),
        eq(inspections.deviationId, trace.deviationId),
        eq(inspections.resolved, false),
      )
    : trace.commitSha
      ? and(
          eq(inspections.projectId, projectId),
          eq(inspections.commitSha, trace.commitSha),
          eq(inspections.resolved, false),
        )
      : null;

  if (openWhere) {
    const existing = (
      await db
        .select()
        .from(inspections)
        .where(openWhere)
        .orderBy(desc(inspections.createdAt))
        .limit(1)
    )[0];
    if (existing) {
      await db
        .update(inspections)
        .set({ traceGraph: { nodes: trace.nodes } as unknown as object })
        .where(eq(inspections.id, existing.id));
      return { trace, inspection: existing };
    }
  }

  const [inspection] = await db
    .insert(inspections)
    .values({
      projectId,
      deviationId: trace.deviationId,
      commitSha: trace.commitSha,
      source,
      traceGraph: { nodes: trace.nodes } as unknown as object,
    })
    .returning();

  if (trace.deviationId) {
    await db
      .update(deviations)
      .set({ triggeredInspectionId: inspection.id })
      .where(eq(deviations.id, trace.deviationId));
  }

  return { trace, inspection };
}

/**
 * After a capture run, auto-create an Inspection when the latest deviation is
 * major and none was triggered yet (webhook/deploy path, docs/15 §3.4).
 */
export async function maybeAutoInspect(projectId: string): Promise<void> {
  const live = await getLatestSnapshotRow(projectId);
  if (!live) return;
  const dev = (
    await db.select().from(deviations).where(eq(deviations.snapshotId, live.id)).orderBy(desc(deviations.id)).limit(1)
  )[0];
  if (!dev || dev.triggeredInspectionId) return;
  if (deviationBand(dev.score, dev.method === "embeddings" ? "embeddings" : "lexical") !== "major") return;
  await createInspectionRecord(projectId, dev.id, "deploy");
}