import { apiGet } from "../http";
import { ApiError } from "../errors";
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

interface VercelTeam {
  id: string;
  slug: string;
  name: string;
}

async function vercelGet<T>(path: string, token: string, query?: Record<string, string | number | undefined>): Promise<T> {
  return apiGet<T>(VERCEL_API, path, token, query);
}

/**
 * Full-account (+ team-scoped/project-scoped) handling: `/v2/user` and
 * `/v2/teams` are user/account-level endpoints and may be denied with
 * 401/403/404 for team- or project-scoped tokens. Those are tolerated as
 * display-only; verification falls back to `GET /v9/projects` (Vercel infers
 * the token's team when `teamId`/`slug` are omitted). Genuine invalid tokens
 * still fail because the projects endpoint rejects them too.
 */
async function vercelGetOptional<T>(path: string, token: string): Promise<T | null> {
  try {
    return await vercelGet<T>(path, token);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) return null;
    throw err;
  }
}

/** Verify a token and list the user + teams it can access (used by Connections). */
export async function verifyVercelToken(token: string) {
  const [user, teamsRes] = await Promise.all([
    vercelGetOptional<{ user?: { username?: string; name?: string } }>("/v2/user", token),
    vercelGetOptional<{ teams?: VercelTeam[] }>("/v2/teams", token),
  ]);

  // Full-account token: /v2/teams is reachable and lists the account's teams.
  if (teamsRes !== null) {
    const teamList = (teamsRes.teams ?? []).map((t) => ({ id: t.id, slug: t.slug, name: t.name }));
    return {
      login: user?.user?.username ?? user?.user?.name ?? teamList[0]?.slug ?? teamList[0]?.name ?? "Vercel user",
      avatarUrl: null,
      teams: teamList,
    };
  }

  // Team- or project-scoped token: both user-level endpoints were denied.
  // Validate through the projects list (no teamId/slug - Vercel infers the
  // token's team) and derive the owning team from the response.
  const res = await vercelGet<{ projects?: { accountId?: string; accountName?: string }[] }>("/v9/projects", token, { limit: 100 });
  const first = (res.projects ?? [])[0];
  const derivedTeam: VercelTeam | undefined = first?.accountId
    ? { id: first.accountId, slug: first.accountName ?? first.accountId, name: first.accountName ?? first.accountId }
    : undefined;
  return {
    login: user?.user?.username ?? user?.user?.name ?? derivedTeam?.name ?? "Vercel user",
    avatarUrl: null,
    teams: derivedTeam ? [derivedTeam] : [],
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