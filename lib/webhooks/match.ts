import { eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { connectorCredentials, projects } from "@/lib/db/schema";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";

function slugify(repoUrl: string): string | null {
  const repo = GitHubRepoUrlSchema.safeParse(repoUrl);
  return repo.success ? `${repo.data.owner}/${repo.data.repo}` : null;
}

/** Projects whose GitHub repo matches a webhook `full_name` (owner/repo). */
export async function projectIdsForGithubRepo(fullName: string | undefined): Promise<string[]> {
  if (!fullName) return [];
  const rows = await db.select().from(projects).where(isNotNull(projects.repoUrl));
  return rows.filter((p) => slugify(p.repoUrl ?? "") === fullName.toLowerCase()).map((p) => p.id);
}

async function projectIdsForWorkspaces(workspaceIds: string[]): Promise<string[]> {
  if (workspaceIds.length === 0) return [];
  const rows = await db.select().from(projects).where(inArray(projects.workspaceId, workspaceIds));
  return rows.map((p) => p.id);
}

/** Projects whose stored Vercel config matches a deployment's projectId. */
export async function projectIdsForVercelProject(projectId: string | undefined): Promise<string[]> {
  if (!projectId) return [];
  const creds = await db.select().from(connectorCredentials).where(eq(connectorCredentials.provider, "vercel"));
  const workspaceIds = creds
    .filter((c) => {
      const cfg = (c.config ?? {}) as Record<string, unknown>;
      return cfg.projectId === projectId;
    })
    .map((c) => c.workspaceId);
  return projectIdsForWorkspaces(workspaceIds);
}

/** Projects whose stored Sentry config matches an event's project slug. */
export async function projectIdsForSentryProject(projectSlug: string | undefined): Promise<string[]> {
  if (!projectSlug) return [];
  const creds = await db.select().from(connectorCredentials).where(eq(connectorCredentials.provider, "sentry"));
  const workspaceIds = creds
    .filter((c) => {
      const cfg = (c.config ?? {}) as Record<string, unknown>;
      return cfg.project === projectSlug;
    })
    .map((c) => c.workspaceId);
  return projectIdsForWorkspaces(workspaceIds);
}