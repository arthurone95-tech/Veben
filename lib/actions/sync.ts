"use server";

import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { connectorCredentials, deviations, snapshots } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getOwnedWorkspaceOrNull, getProjectWithAccess } from "@/lib/db/access";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { githubConnector } from "@/lib/connectors/github";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { decryptSecret } from "@/lib/connectors/credentials";
import { deviationScore } from "@/lib/ai/deviation";
import { deviationBand, type DeviationBand } from "@/lib/utils/deviation-band";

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
}

export interface DriftView {
  latestScore: number | null;
  band: DeviationBand | null;
  thresholdExceeded: boolean;
  history: DriftPoint[];
  commits: CommitRow[];
  blueprintVersion: number | null;
  blueprintContent: string | null;
}

type SyncErrorCode =
  | "unauthorized"
  | "no_blueprint"
  | "no_repo"
  | "not_connected"
  | "no_key"
  | "no_data"
  | "github_error";

/** Connection status for a workspace (docs/07 GET /api/connectors/status). */
export async function getConnectionAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return { connected: false as const, provider: null, account: null, health: "unavailable" as const };

  const creds = await db
    .select()
    .from(connectorCredentials)
    .where(eq(connectorCredentials.workspaceId, workspaceId))
    .limit(1);

  if (!creds[0]) return { connected: false as const, provider: null, account: null, health: "unavailable" as const };

  let account: { login: string; avatarUrl: string | null } | null = null;
  let health: "ok" | "unavailable" = "unavailable";
  try {
    const token = await decryptSecret(creds[0].accessToken);
    const user = await githubConnector.fetchUser!(token);
    account = { login: user.login, avatarUrl: user.avatarUrl };
    health = "ok";
  } catch {
    account = null;
    health = "unavailable";
  }

  return { connected: true, provider: creds[0].provider, account, health };
}

/** Remove the stored GitHub credential for a workspace (design §3.6 Revoke). */
export async function revokeConnectionAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return { ok: false as const, error: "Workspace not found." };

  await db.delete(connectorCredentials).where(eq(connectorCredentials.workspaceId, workspaceId));
  revalidatePath("/connections");
  return { ok: true as const };
}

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
    return { ok: false, code: "github_error", error: err instanceof Error ? err.message : "GitHub request failed." };
  }
  const { commits } = githubConnector.normalize(raw);

  const score = deviationScore(blueprint.content, commits.map((c) => c.message));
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

  const band = deviationBand(score);
  await db.insert(deviations).values({
    snapshotId: snapshot.id,
    score,
    thresholdExceeded: band === "major",
  });

  revalidatePath("/drift");
  return { ok: true, deviation: score, band, commits: commits.length };
}

interface LatestDeviationRow {
  score: number;
  thresholdExceeded: boolean;
  capturedAt: Date;
  snapshotId: string;
}

/** Dashboard data (docs/07 GET /projects/:id/deviations). */
export async function getDriftAction(projectId: string): Promise<DriftView> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  const empty: DriftView = {
    latestScore: null,
    band: null,
    thresholdExceeded: false,
    history: [],
    commits: [],
    blueprintVersion: null,
    blueprintContent: null,
  };
  if (!access) return empty;

  const blueprint = await getLatestBlueprint(projectId);
  const latestRows: LatestDeviationRow[] = await db
    .select({
      score: deviations.score,
      thresholdExceeded: deviations.thresholdExceeded,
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
      band: deviationBand(r.score),
    }));

  const latest = latestRows[0];
  const latestSnapshot = latest
    ? await db.select().from(snapshots).where(eq(snapshots.id, latest.snapshotId)).limit(1)
    : [];
  const commits = parseCommits(metadataCommits(latestSnapshot[0]?.metadata));

  return {
    latestScore: latest?.score ?? null,
    band: latest ? deviationBand(latest.score) : null,
    thresholdExceeded: latest?.thresholdExceeded ?? false,
    history,
    commits,
    blueprintVersion: blueprint?.version ?? null,
    blueprintContent: blueprint?.content ?? null,
  };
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
    }));
}