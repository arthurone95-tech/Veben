"use server";

import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { blueprints, revisions } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { uuidSchema } from "@/lib/utils/uuid";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

const LockBlueprintSchema = z.object({
  projectId: uuidSchema,
  content: z.string().trim().min(1, "Blueprint content is required."),
  reason: z.string().trim().max(1000).optional(),
});

export interface BlueprintView {
  version: number;
  content: string;
  isLocked: boolean;
  createdAt: string;
}

export interface BlueprintRevision {
  id: string;
  reason: string;
  previousContent: string;
  newContent: string;
  createdAt: string;
}

/**
 * Lock a Blueprint as the True North (docs/05 Flow 1, docs/10 Step 5).
 * - First lock creates version 1 and records an "Initial Blueprint" revision.
 * - Subsequent locks version-increment and require a human-written reason,
 *   recorded in the immutable revisions log (previous content archived).
 */
export async function lockBlueprintAction(input: {
  projectId: string;
  content: string;
  reason?: string;
}) {
  const userId = await requireUserId();
  const parsed = LockBlueprintSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, code: "invalid" as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const access = await getProjectWithAccess(userId, parsed.data.projectId);
  if (!access) return { ok: false as const, code: "unauthorized" as const, error: "Project not found." };

  const content = parsed.data.content.trim();
  const latest = await getLatestBlueprint(parsed.data.projectId);

  if (!latest) {
    const [created] = await db
      .insert(blueprints)
      .values({ projectId: parsed.data.projectId, version: 1, content, isLocked: true })
      .returning();
    await db.insert(revisions).values({
      blueprintId: created.id,
      previousContent: "",
      newContent: content,
      reason: "Initial Blueprint",
    });
    touchCache();
    await trackEvent(APP_EVENTS.BLUEPRINT_LOCKED, { version: 1 }, userId);
    return { ok: true as const, version: 1 };
  }

  if (latest.content === content) {
    return { ok: false as const, code: "no_change" as const, error: "Nothing changed since the last lock." };
  }

  const reason = parsed.data.reason?.trim();
  if (!reason) {
    return { ok: false as const, code: "reason_required" as const, error: "A reason is required when changing a locked Blueprint." };
  }

  const [created] = await db
    .insert(blueprints)
    .values({ projectId: parsed.data.projectId, version: latest.version + 1, content, isLocked: true })
    .returning();
  await db.insert(revisions).values({
    blueprintId: created.id,
    previousContent: latest.content,
    newContent: content,
    reason,
  });

touchCache();
    await trackEvent(
      created.version > 1 ? APP_EVENTS.BLUEPRINT_REVISION : APP_EVENTS.BLUEPRINT_LOCKED,
      { version: created.version },
      userId,
    );
    return { ok: true as const, version: created.version };
}

export async function unlockBlueprintAction(projectId: string) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false as const, error: "Project not found." };

  const latest = await getLatestBlueprint(projectId);
  if (!latest) return { ok: false as const, error: "No Blueprint to unlock." };

  await db.update(blueprints).set({ isLocked: false }).where(eq(blueprints.id, latest.id));
  touchCache();
  return { ok: true as const };
}

export async function getBlueprintAction(
  projectId: string,
): Promise<{ blueprint: BlueprintView | null; revisions: BlueprintRevision[] }> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { blueprint: null, revisions: [] };

  const latest = await getLatestBlueprint(projectId);
  const revisionRows = await db
    .select({
      id: revisions.id,
      reason: revisions.reason,
      previousContent: revisions.previousContent,
      newContent: revisions.newContent,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .innerJoin(blueprints, eq(blueprints.id, revisions.blueprintId))
    .where(eq(blueprints.projectId, projectId))
    .orderBy(desc(revisions.createdAt));

  return {
    blueprint: latest
      ? {
          version: latest.version,
          content: latest.content,
          isLocked: latest.isLocked,
          createdAt: latest.createdAt.toISOString(),
        }
      : null,
    revisions: revisionRows.map((r) => ({
      id: r.id,
      reason: r.reason,
      previousContent: r.previousContent,
      newContent: r.newContent,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function getRevisionAction(
  projectId: string,
  revisionId: string,
): Promise<BlueprintRevision | null> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;

  const [row] = await db
    .select({
      id: revisions.id,
      reason: revisions.reason,
      previousContent: revisions.previousContent,
      newContent: revisions.newContent,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .innerJoin(blueprints, eq(blueprints.id, revisions.blueprintId))
    .where(and(eq(blueprints.projectId, projectId), eq(revisions.id, revisionId)))
    .limit(1);

  return row
    ? {
        id: row.id,
        reason: row.reason,
        previousContent: row.previousContent,
        newContent: row.newContent,
        createdAt: row.createdAt.toISOString(),
      }
    : null;
}

function touchCache() {
  revalidatePath("/blueprint");
  revalidatePath("/drift");
}