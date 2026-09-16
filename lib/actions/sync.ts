"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commits as commitsTable, connectorCredentials, deviations, foundationViolations, snapshots } from "@/lib/db/schema";
import { scanFoundationSafely } from "@/lib/engine/foundation";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { upsertCommits } from "@/lib/db/upserts";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { githubConnector } from "@/lib/connectors/github";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { decryptSecret } from "@/lib/connectors/credentials";
import { friendlyProviderMessage } from "@/lib/connectors/errors";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";
import { computeDeviation, deviationForMessages } from "@/lib/engine/deviation-v2";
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

export interface FoundationViolationView {
  id: string;
  rule: string;
  commitSha: string;
  commitMessage: string;
  matchKind: "message" | "path";
  matched: string;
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
  violations: FoundationViolationView[];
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
 * Manual GitHub sync (docs/07 POST /api/connectors/github/sync):
 * fetch commits + pulls, create an As-Built snapshot, compute and store a
 * Deviation against the current Blueprint.
 */
export async function syncProjectAction(
  projectId: string,
): Promise<{ ok: true; deviation: number; band: DeviationBand; commits: number } | { ok: false; code: SyncErrorCode; error: string }> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  const blueprint = await getLatestBlueprint(projectId);
  if (!blueprint) return { ok: false, code: "no_blueprint", error: "Lock your Blueprint first." };

  const repoUrl = access.project.repoUrl;
  if (!repoUrl) return { ok: false, code: "no_repo", error: "This project has no repository URL." };
  const repo = GitHubRepoUrlSchema.safeParse(repoUrl);
  if (!repo.success) return { ok: false, code: "no_repo", error: "Repository URL is not a GitHub URL." };

  const creds = await db
    .select()
    .from(connectorCredentials)
    .where(eq(connectorCredentials.workspaceId, access.workspaceId))
    .limit(1);
  if (!creds[0]) return { ok: false, code: "not_connected", error: "Connect GitHub first." };

  let token: string;
  try {
    token = await decryptSecret(creds[0].accessToken);
  } catch {
    return { ok: false, code: "no_key", error: "Credentials encryption key is not configured." };
  }

  let raw;
  try {
    raw = await githubConnector.fetchData({ repo: repo.data, accessToken: token, perPage: 25 });
  } catch (err) {
    return { ok: false, code: "github_error", error: friendlyProviderMessage(err, { provider: "github" }) };
  }
  const normalized = githubConnector.normalize(raw);
  const commits = normalized.commits ?? [];
  // Persist normalized commits so As-Built's Recent Commits shows them
  // immediately (previously they only lived inside the snapshot metadata).
  await upsertCommits(projectId, commits);

  const { score, method } = await computeDeviation(blueprint.content, commits.map((c) => c.message));
  if (score === null) return { ok: false, code: "no_data", error: "No commit messages to compare." };

  const latestCommit = commits[0];
  const [snapshot] = await db
    .insert(snapshots)
    .values({
      projectId,
      commitSha: latestCommit?.sha ?? "",
      metadata: { commits, pulls: [] },
    })
    .returning();

  const band = deviationBand(score, method);
  await db.insert(deviations).values({
    snapshotId: snapshot.id,
    score,
    thresholdExceeded: band === "major",
    method,
  });

  await scanFoundationSafely(projectId, commits, snapshot.id);

  await trackEvent(APP_EVENTS.GITHUB_SYNC, { commits: commits.length }, userId);
  revalidatePath("/drift");
  return { ok: true, deviation: score, band, commits: commits.length };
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
    .where(eq(snapshots.projectId, projectId))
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

  const violationRows = await db
    .select({
      id: foundationViolations.id,
      rule: foundationViolations.rule,
      commitSha: foundationViolations.commitSha,
      commitMessage: commitsTable.message,
      matchKind: foundationViolations.matchKind,
      matched: foundationViolations.matched,
      createdAt: foundationViolations.createdAt,
    })
    .from(foundationViolations)
    .leftJoin(commitsTable, eq(commitsTable.sha, foundationViolations.commitSha))
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .orderBy(desc(foundationViolations.createdAt))
    .limit(8);

  const violations: FoundationViolationView[] = violationRows.map((r) => ({
    id: r.id,
    rule: r.rule,
    commitSha: r.commitSha,
    commitMessage: r.commitMessage ?? "",
    matchKind: r.matchKind === "path" ? "path" : "message",
    matched: r.matched,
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