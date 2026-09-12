import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { projects, userSubscriptions, workspaces } from "@/lib/db/schema";

/**
 * Ownership-scoped access helpers. The application connects to Postgres with
 * the database role (which bypasses RLS), so every server action additionally
 * enforces authorization here (docs/08 §2, docs/06 §3 defense in depth).
 */

export async function getOwnedWorkspaces(userId: string) {
  return db.select().from(workspaces).where(eq(workspaces.ownerId, userId)).orderBy(desc(workspaces.createdAt));
}

export async function getOwnedWorkspaceOrNull(userId: string, workspaceId: string) {
  const rows = await db
    .select()
    .from(workspaces)
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.ownerId, userId)));
  return rows[0] ?? null;
}

export async function getProjectWithAccess(userId: string, projectId: string) {
  const rows = await db
    .select({ project: projects, workspaceId: workspaces.id })
    .from(projects)
    .innerJoin(workspaces, and(eq(workspaces.id, projects.workspaceId), eq(workspaces.ownerId, userId)))
    .where(eq(projects.id, projectId));
  return rows[0] ?? null;
}

/**
 * Latest subscription row owned by the user (or null). Subscriptions are owned
 * by the authenticated user and apply to that user's workspaces (Phase 4 M3).
 */
export async function getSubscriptionForUser(userId: string) {
  const rows = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, userId))
    .orderBy(desc(userSubscriptions.updatedAt))
    .limit(1);
  return rows[0] ?? null;
}