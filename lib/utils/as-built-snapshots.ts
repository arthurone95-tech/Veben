/**
 * Snapshot presentation helpers (docs/15 §3.2 SnapshotRow), pure and exported
 * for unit testing. Lives OUTSIDE server-action files so it can be synchronous.
 *
 * Linking rule (Round 3): a snapshot matches the deployment whose commit ref
 * (full or short SHA) corresponds to the snapshot's commit. The most recent
 * matching deployment is used; without one the row is a manual capture.
 * Deviation is the first (latest) deviation row per snapshot.
 */

import { deployments, deviations, snapshots } from "@/lib/db/schema";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";
import { shaMatches } from "@/lib/utils/sha-match";

export interface AsBuiltSnapshotRow {
  id: string;
  commitSha: string;
  capturedAt: string;
  deployed: boolean;
  state: string;
  environment: string | null;
  url: string | null;
  deployedAt: string | null;
  deviation: number | null;
  deviationId: string | null;
  band: DeviationBand | null;
}

export function buildAsBuiltSnapshotRows(
  snapshotRows: (typeof snapshots.$inferSelect)[],
  devRows: (typeof deviations.$inferSelect)[],
  deploymentPool: (typeof deployments.$inferSelect)[],
): AsBuiltSnapshotRow[] {
  const deviationBySnapshot = new Map<string, (typeof deviations.$inferSelect)>();
  for (const row of devRows) {
    if (!deviationBySnapshot.has(row.snapshotId)) deviationBySnapshot.set(row.snapshotId, row);
  }
  return snapshotRows.map((snapshot) => {
    const deviation = deviationBySnapshot.get(snapshot.id);
    const matched = deploymentPool.find((d) => d.commitSha && shaMatches(d.commitSha, snapshot.commitSha));
    return {
      id: snapshot.id,
      commitSha: snapshot.commitSha,
      capturedAt: snapshot.capturedAt.toISOString(),
      deployed: Boolean(matched),
      state: matched?.state ?? "manual",
      environment: matched?.environment ?? null,
      url: matched?.url ?? null,
      deployedAt: matched?.deployedAt ? matched.deployedAt.toISOString() : null,
      deviation: deviation?.score ?? null,
      deviationId: deviation?.id ?? null,
      band: deviation ? deviationBand(deviation.score, deviation.method === "embeddings" ? "embeddings" : "lexical") : null,
    };
  });
}