"use server";

import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { blueprints, foundations, projects, revisions } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getOwnedWorkspaces } from "@/lib/db/access";

/**
 * Settings → Data & Privacy: download my data.
 *
 * Gathers the authenticated user's portable content (workspaces, projects,
 * blueprints, revisions, foundations) as a JSON-serializable object. Connector
 * credentials, webhook payloads, and analytics data are deliberately excluded:
 * they are secrets or operational records, not user-authored content.
 */
export async function exportDataAction() {
  const userId = await requireUserId();

  const workspaces = await getOwnedWorkspaces(userId);

  const workspacesOut = await Promise.all(
    workspaces.map(async (workspace) => {
      const projectRows = await db
        .select()
        .from(projects)
        .where(eq(projects.workspaceId, workspace.id))
        .orderBy(projects.name);

      const projectsOut = await Promise.all(
        projectRows.map(async (project) => {
          const blueprintRows = await db
            .select()
            .from(blueprints)
            .where(eq(blueprints.projectId, project.id))
            .orderBy(blueprints.version);

          const revisionRows = blueprintRows.length
            ? await db
                .select()
                .from(revisions)
                .innerJoin(blueprints, eq(revisions.blueprintId, blueprints.id))
                .where(eq(blueprints.projectId, project.id))
                .orderBy(desc(revisions.createdAt))
            : [];

          const foundationRows = await db
            .select()
            .from(foundations)
            .where(eq(foundations.projectId, project.id))
            .orderBy(foundations.createdAt);

          return {
            id: project.id,
            name: project.name,
            repoUrl: project.repoUrl,
            blueprints: blueprintRows.map((b) => ({
              version: b.version,
              content: b.content,
              isLocked: b.isLocked,
              createdAt: b.createdAt.toISOString(),
            })),
            revisions: revisionRows.map(({ revisions: r }) => ({
              blueprintId: r.blueprintId,
              reason: r.reason,
              triggerCommitSha: r.triggerCommitSha,
              createdAt: r.createdAt.toISOString(),
            })),
            foundations: foundationRows.map((f) => ({
              rule: f.rule,
              isActive: f.isActive,
              createdAt: f.createdAt.toISOString(),
            })),
          };
        }),
      );

      return {
        id: workspace.id,
        name: workspace.name,
        createdAt: workspace.createdAt.toISOString(),
        projects: projectsOut,
      };
    }),
  );

  return {
    ok: true as const,
    exportedAt: new Date().toISOString(),
    data: {
      role: "user",
      workspaces: workspacesOut,
    },
  };
}