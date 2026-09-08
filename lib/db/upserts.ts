import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { commits, deployments, errorGroups, webhookEvents } from "@/lib/db/schema";
import type { NormalizedCommit, NormalizedDeployment, NormalizedErrorGroup } from "@/lib/connectors/schemas";

/** Upsert normalized commits for a project (dedupe by project + sha). */
export async function upsertCommits(projectId: string, rows: NormalizedCommit[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(commits)
    .values(
      rows.map((c) => ({
        projectId,
        sha: c.sha,
        message: c.message,
        author: c.author,
        committedAt: c.timestamp,
        branch: c.branch,
        changedFiles: c.changed_files.length > 0 ? c.changed_files : null,
        rawUrl: c.raw_url,
      })),
    )
    .onConflictDoUpdate({
      target: [commits.projectId, commits.sha],
      set: {
        message: sql`excluded.message`,
        author: sql`excluded.author`,
        committedAt: sql`excluded.committed_at`,
        branch: sql`excluded.branch`,
        changedFiles: sql`excluded.changed_files`,
        rawUrl: sql`excluded.raw_url`,
      },
    });
}

/** Upsert normalized Vercel deployments (dedupe by project + external id). */
export async function upsertDeployments(projectId: string, rows: NormalizedDeployment[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(deployments)
    .values(
      rows.map((d) => ({
        projectId,
        externalId: d.id,
        state: d.state,
        environment: d.environment,
        url: d.url,
        commitSha: d.commitSha || null,
        deployedAt: d.createdAt,
      })),
    )
    .onConflictDoUpdate({
      target: [deployments.projectId, deployments.externalId],
      set: {
        state: sql`excluded.state`,
        environment: sql`excluded.environment`,
        url: sql`excluded.url`,
        commitSha: sql`excluded.commit_sha`,
        deployedAt: sql`excluded.deployed_at`,
      },
    });
}

/** Upsert normalized Sentry error groups (dedupe by project + external id). */
export async function upsertErrorGroups(projectId: string, rows: NormalizedErrorGroup[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(errorGroups)
    .values(
      rows.map((g) => ({
        projectId,
        externalId: g.id,
        title: g.title,
        level: g.level,
        eventCount: g.eventCount,
        release: g.release,
        status: g.status,
        permalink: g.permalink,
        firstSeenAt: g.firstSeenAt,
        lastSeenAt: g.lastSeenAt,
      })),
    )
    .onConflictDoUpdate({
      target: [errorGroups.projectId, errorGroups.externalId],
      set: {
        title: sql`excluded.title`,
        level: sql`excluded.level`,
        eventCount: sql`excluded.event_count`,
        release: sql`excluded.release`,
        status: sql`excluded.status`,
        permalink: sql`excluded.permalink`,
        firstSeenAt: sql`excluded.first_seen_at`,
        lastSeenAt: sql`excluded.last_seen_at`,
      },
    });
}

/**
 * Record a received webhook with an idempotency key (provider + external id).
 * Returns { inserted: true, id } for a new event, or { inserted: false } when
 * the same external id was already received (provider re-delivery).
 */
export async function recordWebhookEvent(input: {
  provider: string;
  eventType: string;
  externalId: string;
  payload: unknown;
}): Promise<{ inserted: boolean; id: string | null }> {
  const rows = await db
    .insert(webhookEvents)
    .values({
      provider: input.provider,
      eventType: input.eventType,
      externalId: input.externalId,
      payload: input.payload,
      status: "received",
    })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.externalId] })
    .returning({ id: webhookEvents.id });
  return rows.length > 0 ? { inserted: true, id: rows[0].id } : { inserted: false, id: null };
}

/** Mark a webhook event processed (or failed with an error message). */
export async function markWebhookProcessed(id: string, error?: string): Promise<void> {
  await db
    .update(webhookEvents)
    .set({ status: error ? "failed" : "processed", error: error ?? null, processedAt: new Date() })
    .where(eq(webhookEvents.id, id));
}