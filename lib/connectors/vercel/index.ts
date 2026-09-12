import { apiGet } from "../http";
import type { FetchParams, NormalizedShape, RawData } from "../types";
import { NormalizedDeploymentSchema, NormalizedShapeSchema } from "../schemas";

/**
 * Vercel Connector (docs/02 Module B, docs/12 Phase 2).
 * Token-based (VERCEL_API_TOKEN), read-only. Deployments are normalized for
 * the As-Built engine. No provider OAuth in Phase 2 (design docs/15 §0.2).
 */
const VERCEL_API = process.env.VERCEL_API_BASE ?? "https://api.vercel.com";

interface RawDeployment {
  uid?: string;
  id?: string;
  readyState?: string;
  state?: string;
  target?: string | null;
  url?: string;
  created?: number;
  meta?: { githubCommitSha?: string; gitCommitSha?: string } | null;
}

async function vercelGet<T>(path: string, token: string, query?: Record<string, string | number | undefined>): Promise<T> {
  return apiGet<T>(VERCEL_API, path, token, query);
}

/** Verify a token and list the user + teams it can access (used by Connections). */
export async function verifyVercelToken(token: string) {
  const [user, teams] = await Promise.all([
    vercelGet<{ user?: { username?: string; name?: string } }>("/v2/user", token),
    vercelGet<{ teams?: { id: string; slug: string; name: string }[] }>("/v2/teams", token),
  ]);
  return {
    login: user.user?.username ?? user.user?.name ?? "vercel",
    avatarUrl: null,
    teams: (teams.teams ?? []).map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
  };
}

/** Projects visible to a token, optionally scoped to a team. */
export async function listVercelProjects(token: string, teamId?: string) {
  const res = await vercelGet<{ projects?: { id: string; name: string }[] }>("/v9/projects", token, {
    teamId,
    limit: 100,
  });
  return (res.projects ?? []).map((p) => ({ id: p.id, name: p.name }));
}

export const vercelConnector = {
  async authenticate(): Promise<never> {
    throw new Error("Vercel uses token-based authentication in Phase 2 (no OAuth).");
  },
  /** Health/id check used by Connections (docs/07 status endpoint). */
  async fetchUser(token: string) {
    const info = await verifyVercelToken(token);
    return { login: info.login, avatarUrl: null };
  },
  async fetchData(params: FetchParams): Promise<RawData> {
    const deployments = await vercelGet<{ deployments?: RawDeployment[] }>("/v6/deployments", params.accessToken, {
      projectId: params.projectId,
      teamId: params.teamId,
      limit: params.perPage ?? 20,
    });
    return { deployments: deployments.deployments ?? [] };
  },
  normalize(raw: RawData): NormalizedShape {
    const deployments = (Array.isArray(raw.deployments) ? raw.deployments : []).map((d, idx) => {
      const dep = d as RawDeployment;
      const state = (dep.readyState ?? dep.state ?? "UNKNOWN").toUpperCase();
      const environment =
        dep.target === "production" ? "production" : dep.target === "preview" ? "preview" : "development";
      const commitSha = dep.meta?.githubCommitSha ?? dep.meta?.gitCommitSha ?? "";
      return NormalizedDeploymentSchema.parse({
        id: dep.uid ?? dep.id ?? `deployment-${idx}`,
        state,
        environment,
        url: dep.url ? `https://${dep.url}` : "",
        commitSha,
        createdAt: dep.created ? new Date(dep.created) : new Date(),
      });
    });
    return NormalizedShapeSchema.parse({ deployments });
  },
};