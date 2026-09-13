import { apiGet } from "../http";
import type { FetchParams, NormalizedShape, RawData } from "../types";
import { NormalizedErrorGroupSchema, NormalizedShapeSchema } from "../schemas";

/**
 * Sentry Connector (docs/02 Module B, docs/12 Phase 2).
 * Token-based (SENTRY_AUTH_TOKEN), read-only. Error groups are normalized for
 * the Inspect runtime-error node. No provider OAuth in Phase 2.
 */
const SENTRY_API = process.env.SENTRY_API_BASE ?? "https://sentry.io/api/0";

interface RawIssue {
  id?: number;
  title?: string;
  level?: string;
  /** Sentry reports `count` as a string even when the value is numeric. */
  count?: number | string;
  status?: string;
  permalink?: string;
  firstSeen?: string;
  lastSeen?: string;
  firstRelease?: { version?: string } | null;
  lastRelease?: { version?: string } | null;
}

async function sentryGet<T>(path: string, token: string, query?: Record<string, string | number | undefined>): Promise<T> {
  return apiGet<T>(SENTRY_API, path, token, query);
}

/** Verify a token and list accessible organizations (used by Connections). */
export async function verifySentryToken(token: string) {
  const orgs = await sentryGet<{ slug: string; name: string; id: string }[]>("/organizations/", token);
  const first = orgs[0];
  return { login: first?.name ?? first?.slug ?? "sentry", orgs, avatarUrl: null };
}

/** Projects within an organization. */
export async function listSentryProjects(token: string, org: string) {
  const projects = await sentryGet<{ slug: string; name: string; id: string }[]>(
    `/organizations/${encodeURIComponent(org)}/projects/`,
    token,
  );
  return projects.map((p) => ({ slug: p.slug, name: p.name, id: p.id }));
}

/** Release version for an issue, resolved from the single-issue payload (the
 *  dedicated `/issues/{id}/releases/latest/` endpoint returns 404 for these
 *  projects, so it must not be used for the As-Built path). */
async function issueReleaseFromDetail(token: string, issueId: number): Promise<string | null> {
  try {
    const detail = await sentryGet<{
      lastRelease?: { version?: string } | null;
      firstRelease?: { version?: string } | null;
    }>(`/issues/${issueId}/`, token);
    return detail.lastRelease?.version ?? detail.firstRelease?.version ?? null;
  } catch {
    return null;
  }
}

const MAX_ERROR_GROUPS = 15;

export const sentryConnector = {
  async authenticate(): Promise<never> {
    throw new Error("Sentry uses token-based authentication in Phase 2 (no OAuth).");
  },
  async fetchUser(token: string) {
    const info = await verifySentryToken(token);
    return { login: info.login, avatarUrl: null };
  },
  async fetchData(params: FetchParams): Promise<RawData> {
    const { org, project } = params;
    if (!org || !project) throw new Error("Sentry connector requires an org and project.");
    const issues = await sentryGet<RawIssue[]>(
      `/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/issues/`,
      params.accessToken,
      {
        query: "is:unresolved",
        statsPeriod: "14d",
        shortIdLookup: 1,
        limit: MAX_ERROR_GROUPS,
      },
    );
    const withReleases = await Promise.all(
      issues.map(async (issue) => {
        let release = issue.lastRelease?.version ?? issue.firstRelease?.version ?? null;
        if (release === null && issue.id) {
          release = await issueReleaseFromDetail(params.accessToken, issue.id);
        }
        return { issue, release };
      }),
    );
    return { errorGroups: withReleases };
  },
  normalize(raw: RawData): NormalizedShape {
    const groups = (Array.isArray(raw.errorGroups) ? raw.errorGroups : []).map((g, idx) => {
      const entry = g as { issue: RawIssue; release: string | null };
      const issue = entry.issue ?? {};
      return NormalizedErrorGroupSchema.parse({
        id: String(issue.id ?? idx),
        title: issue.title ?? "",
        level: issue.level ?? "error",
        eventCount: Number(issue.count ?? 0),
        release: entry.release,
        status: issue.status ?? "unresolved",
        permalink: issue.permalink ?? "",
        firstSeenAt: issue.firstSeen ? new Date(issue.firstSeen) : new Date(),
        lastSeenAt: issue.lastSeen ? new Date(issue.lastSeen) : new Date(),
      });
    });
    return NormalizedShapeSchema.parse({ errorGroups: groups });
  },
};