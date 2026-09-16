"use server";

import { z } from "zod";
import { and, eq, desc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { deviations, projects, snapshots } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getOwnedWorkspaceOrNull, getProjectWithAccess } from "@/lib/db/access";
import { getLatestBlueprint } from "@/lib/db/blueprint-utils";
import { uuidSchema } from "@/lib/utils/uuid";
import { deviationBand } from "@/lib/utils/deviation-band";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

const CreateProjectSchema = z.object({
  workspaceId: uuidSchema,
  name: z.string().trim().min(1, "Project name is required.").max(120),
  repoUrl: z.string().trim().url("Repository URL must be a valid URL.").max(500).optional().or(z.literal("")),
});

/**
 * In-process idempotency window: a second create for the same workspace+name
 * inside the window returns the just-created project instead of inserting a
 * duplicate row (guards rapid double-submit / double-click).
 */
const projectCreateWindow = new Map<string, { at: number }>();
const DEDUPE_WINDOW_MS = 5000;

export async function createProjectAction(input: {
  workspaceId: string;
  name: string;
  repoUrl?: string;
}) {
  const userId = await requireUserId();
  const parsed = CreateProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const workspace = await getOwnedWorkspaceOrNull(userId, parsed.data.workspaceId);
  if (!workspace) return { ok: false as const, error: "Workspace not found." };

  const name = parsed.data.name.trim();
  const dedupeKey = `${parsed.data.workspaceId}:${name.toLowerCase()}`;
  const recent = projectCreateWindow.get(dedupeKey);
  if (recent && Date.now() - recent.at < DEDUPE_WINDOW_MS) {
    const existing = (
      await db
        .select()
        .from(projects)
        .where(and(eq(projects.workspaceId, parsed.data.workspaceId), eq(projects.name, name)))
        .limit(1)
    )[0];
    if (existing) {
      return { ok: true as const, project: { id: existing.id, name: existing.name } };
    }
  }

  const [project] = await db
    .insert(projects)
    .values({
      workspaceId: parsed.data.workspaceId,
      name,
      repoUrl: parsed.data.repoUrl?.trim() ? parsed.data.repoUrl.trim() : null,
    })
    .returning();

  projectCreateWindow.set(dedupeKey, { at: Date.now() });
  await trackEvent(APP_EVENTS.PROJECT_CREATED, {}, userId);
  revalidatePath("/projects");
  revalidatePath("/blueprint");
  return { ok: true as const, project: { id: project.id, name: project.name } };
}

const UpdateProjectRepoSchema = z.object({
  projectId: uuidSchema,
  repoUrl: z.string().trim().url("Repository URL must be a valid URL.").max(500).optional().or(z.literal("")),
});

/** Set or clear a project's repository URL (docs/07 PATCH /projects/:id). */
export async function updateProjectRepoAction(input: {
  projectId: string;
  repoUrl?: string;
}) {
  const userId = await requireUserId();
  const parsed = UpdateProjectRepoSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const access = await getProjectWithAccess(userId, parsed.data.projectId);
  if (!access) return { ok: false as const, error: "Project not found." };

  const repoUrl = parsed.data.repoUrl?.trim() ? parsed.data.repoUrl.trim() : null;
  await db
    .update(projects)
    .set({ repoUrl })
    .where(eq(projects.id, parsed.data.projectId));

  revalidatePath("/projects");
  revalidatePath("/drift");
  return { ok: true as const };
}

export async function listProjectsAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return [];
  const rows = await db
    .select()
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId))
    .orderBy(projects.name);
  return rows.map((p) => ({ id: p.id, name: p.name, repoUrl: p.repoUrl }));
}

export async function getProjectAction(projectId: string) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;
  return {
    id: access.project.id,
    name: access.project.name,
    repoUrl: access.project.repoUrl,
    workspaceId: access.workspaceId,
  };
}

/** Projects table payload: name, repo, Blueprint status, latest Deviation badge. */
export async function getProjectsOverviewAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return [];

  const rows = await db
    .select()
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId))
    .orderBy(projects.name);

  const overview = await Promise.all(
    rows.map(async (project) => {
      const bp = await getLatestBlueprint(project.id);
      const dev = await db
        .select({ score: deviations.score, method: deviations.method, at: snapshots.capturedAt })
        .from(deviations)
        .innerJoin(snapshots, eq(snapshots.id, deviations.snapshotId))
        .where(eq(snapshots.projectId, project.id))
        .orderBy(desc(snapshots.capturedAt))
        .limit(1);
      return {
        id: project.id,
        name: project.name,
        repoUrl: project.repoUrl,
        blueprintVersion: bp?.version ?? null,
        isLocked: bp?.isLocked ?? false,
        latestScore: dev[0]?.score ?? null,
        latestBand: dev[0] ? deviationBand(dev[0].score, dev[0].method === "embeddings" ? "embeddings" : "lexical") : null,
        latestAt: dev[0]?.at.toISOString() ?? null,
      };
    }),
  );

  return overview;
}