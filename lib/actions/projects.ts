"use server";

import { z } from "zod";
import { and, eq, desc, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { deviations, projects, snapshots, foundationViolations } from "@/lib/db/schema";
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
        .where(and(eq(snapshots.projectId, project.id), eq(snapshots.source, "production")))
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

/**
 * Workspace-level overview: every project at a glance, plus the few totals that
 * only make sense across all of them.
 *
 * Reads as one pass per question with the questions issued together, so the
 * page costs a fixed handful of queries rather than growing with the number of
 * projects. Access is checked up front, so a workspace the signed-in user does
 * not own yields nothing rather than someone else's project names.
 */
export async function getWorkspaceOverviewAction(workspaceId: string) {
  const userId = await requireUserId();
  const workspace = await getOwnedWorkspaceOrNull(userId, workspaceId);
  if (!workspace) return null;

  const rows = await db
    .select()
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId))
    .orderBy(projects.name);

  const projectIds = rows.map((p) => p.id);

  const [blueprints, latestDeviations, lastCaptures, openViolations] = await Promise.all([
    Promise.all(projectIds.map((id) => getLatestBlueprint(id))),
    projectIds.length
      ? db
          .select({
            projectId: snapshots.projectId,
            score: deviations.score,
            method: deviations.method,
            at: snapshots.capturedAt,
          })
          .from(deviations)
          .innerJoin(snapshots, eq(snapshots.id, deviations.snapshotId))
          .where(
            and(
              inArray(snapshots.projectId, projectIds),
              // Production only. An inspection capture also writes a `deviations`
              // row, and this query is newest-first, so without this filter a Ref
              // Capture would become the workspace's headline drift while the
              // Projects table (which filters) kept showing the production score -
              // the same project reporting two different figures on two screens.
              eq(snapshots.source, "production"),
            ),
          )
          .orderBy(desc(snapshots.capturedAt))
      : Promise.resolve([]),
    projectIds.length
      ? db
          .select({ projectId: snapshots.projectId, at: snapshots.capturedAt })
          .from(snapshots)
          .where(
            and(
              inArray(snapshots.projectId, projectIds),
              // Same reason: "last capture" is a claim about the canonical As-Built,
              // not about whichever ref happened to be inspected most recently.
              eq(snapshots.source, "production"),
            ),
          )
          .orderBy(desc(snapshots.capturedAt))
      : Promise.resolve([]),
    projectIds.length
      ? db
          .select({ projectId: foundationViolations.projectId })
          .from(foundationViolations)
          .where(
            and(
              inArray(foundationViolations.projectId, projectIds),
              eq(foundationViolations.status, "open"),
            ),
          )
      : Promise.resolve([]),
  ]);

  // The Deviation query is ordered newest-first across all projects, so the first
  // row seen for a project is its latest score.
  const latestByProject = new Map<string, (typeof latestDeviations)[number]>();
  for (const row of latestDeviations) {
    if (!latestByProject.has(row.projectId)) latestByProject.set(row.projectId, row);
  }
  const lastCaptureByProject = new Map<string, Date>();
  for (const row of lastCaptures) {
    if (!lastCaptureByProject.has(row.projectId)) lastCaptureByProject.set(row.projectId, row.at);
  }
  const openByProject = new Map<string, number>();
  for (const row of openViolations) {
    openByProject.set(row.projectId, (openByProject.get(row.projectId) ?? 0) + 1);
  }

  const items = rows.map((project, index) => {
    const bp = blueprints[index];
    const dev = latestByProject.get(project.id) ?? null;
    return {
      id: project.id,
      name: project.name,
      repoUrl: project.repoUrl,
      blueprintVersion: bp?.version ?? null,
      isLocked: bp?.isLocked ?? false,
      latestScore: dev?.score ?? null,
      latestBand: dev
        ? deviationBand(dev.score, dev.method === "embeddings" ? "embeddings" : "lexical")
        : null,
      latestAt: dev?.at.toISOString() ?? null,
      openViolations: openByProject.get(project.id) ?? 0,
    };
  });

  // "Worst" is ordered by severity, not alphabetically, and the item is kept rather
  // than just the band: the Overview tile has to know *which* project it is
  // worst, or it can only lead to an unfiltered list.
  const severity: Record<string, number> = { "on-track": 0, minor: 1, major: 2 };
  const worstItem =
    items.length === 0
      ? null
      : items.reduce((worst, item) =>
          item.latestBand && worst.latestBand
            ? severity[item.latestBand] > severity[worst.latestBand!]
              ? item
              : worst
            : item.latestBand
              ? item
              : worst,
        );
  const worstBand = worstItem?.latestBand ?? null;

  return {
    workspaceName: workspace.name,
    items,
    totals: {
      projectCount: items.length,
      lockedBlueprintCount: items.filter((i) => i.isLocked).length,
      openViolationCount: items.reduce((sum, i) => sum + i.openViolations, 0),
      worstBand,
      // Which project produced the worst band, so the Overview tile can open that
      // project's Drift. Without it the tile could only lead to the unfiltered
      // list, which is not what a reader who clicked a *specific* worst wants.
      worstProjectId: worstBand ? (worstItem?.id ?? null) : null,
      worstProjectName: worstBand ? (worstItem?.name ?? null) : null,
      lastCapturedAt: items
        .map((i) => lastCaptureByProject.get(i.id)?.toISOString() ?? null)
        .filter((at): at is string => at !== null)
        .sort()
        .at(-1) ?? null,
    },
  };
}
/**
 * One project's own summary, for the project overview page.
 *
 * Deliberately read as a single pass over independent questions rather than by
 * calling the per-section actions: the overview only needs headline state, and
 * mounting six section actions here would multiply the queries a page load
 * already pays for.
 *
 * Access is checked up front, so this returns null for a project the signed-in
 * user does not own.
 */
export async function getProjectOverviewAction(projectId: string) {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;
  const id = access.project.id;

  const [blueprint, latestDeviation, lastSnapshot, openViolations] = await Promise.all([
    getLatestBlueprint(id),
    db
      .select({ score: deviations.score, method: deviations.method, at: snapshots.capturedAt })
      .from(deviations)
      .innerJoin(snapshots, eq(snapshots.id, deviations.snapshotId))
      .where(and(eq(snapshots.projectId, id), eq(snapshots.source, "production")))
      .orderBy(desc(snapshots.capturedAt))
      .limit(1),
    db
      .select({ at: snapshots.capturedAt })
      .from(snapshots)
      // Production only, for the same reason as the Deviation read above: an
      // inspection capture is request-scoped and must never become the project's
      // canonical "last capture" (docs/14 #105).
      .where(and(eq(snapshots.projectId, id), eq(snapshots.source, "production")))
      .orderBy(desc(snapshots.capturedAt))
      .limit(1),
    db
      .select({ id: foundationViolations.id })
      .from(foundationViolations)
      .where(and(eq(foundationViolations.projectId, id), eq(foundationViolations.status, "open")))
      .limit(1),
  ]);

  const deviation = latestDeviation[0] ?? null;

  return {
    id,
    name: access.project.name,
    repoUrl: access.project.repoUrl,
    blueprintVersion: blueprint?.version ?? null,
    isLocked: blueprint?.isLocked ?? false,
    latestScore: deviation?.score ?? null,
    latestBand: deviation
      ? deviationBand(deviation.score, deviation.method === "embeddings" ? "embeddings" : "lexical")
      : null,
    latestAt: deviation?.at.toISOString() ?? null,
    lastCapturedAt: lastSnapshot[0]?.at.toISOString() ?? null,
    hasOpenViolations: openViolations.length > 0,
  };
}