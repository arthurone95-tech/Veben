/**
 * Standard connector contracts (docs/03 §4, docs/11 §4).
 * Every connector implements this interface so the core logic never knows
 * which provider a payload came from.
 */

export interface AuthConfig {
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  state: string;
  scopes: string[];
}

export interface AuthResult {
  /** URL the user is redirected to in order to authorize the connection. */
  url: string;
}

export interface TokenResult {
  accessToken: string;
  refreshToken?: string | null;
  /** Stable identifier of the authorized account, e.g. GitHub username. */
  account?: string;
}

export interface FetchParams {
  /** Owner/repo pair, e.g. { owner: "acme", repo: "radar" } */
  repo?: { owner: string; repo: string };
  accessToken: string;
  perPage?: number;
  /** Target branch/ref/SHA for commits (passed as sha param to GitHub commits API). */
  sha?: string;
  /** Optional branch name for normalized commits. */
  branch?: string;
  /** Vercel target project/team for deployments. */
  teamId?: string;
  projectId?: string;
  /** Sentry org/project scope for error groups. */
  org?: string;
  project?: string;
}

export interface RawData {
  commits?: unknown[];
  pulls?: unknown[];
  deployments?: unknown[];
  errorGroups?: unknown[];
  branch?: string | null;
}

/** The standardized, Zod-validated output of a connector (docs/07 §3). */
export interface NormalizedShape {
  commits?: NormalizedCommit[];
  pulls?: NormalizedPull[];
  deployments?: NormalizedDeployment[];
  errorGroups?: NormalizedErrorGroup[];
}

export interface NormalizedCommit {
  id: string;
  sha: string;
  message: string;
  author: string;
  timestamp: Date;
  repo: string;
  branch: string;
  changed_files: string[];
  raw_url: string;
}

export interface NormalizedPull {
  id: string;
  number: number;
  title: string;
  description: string;
  state: string;
  sha: string;
  author: string;
  repo: string;
  raw_url: string;
}

/** Normalized Vercel deployment (Phase 2 As-Built). */
export interface NormalizedDeployment {
  id: string;
  state: string;
  environment: string;
  url: string;
  commitSha: string;
  createdAt: Date;
  meta?: Record<string, unknown>;
}

/** Normalized Sentry error group (Phase 2 Runtime Error). */
export interface NormalizedErrorGroup {
  id: string;
  title: string;
  level: string;
  eventCount: number;
  release: string | null;
  status: string;
  permalink: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

export interface ConnectorInterface {
  authenticate(config: AuthConfig): Promise<AuthResult>;
  /** Exchanges the OAuth authorization code for an access token. */
  exchangeCode?(code: string, config: AuthConfig): Promise<TokenResult>;
  /** Lightweight identity check used by health/status (docs/07 status endpoint). */
  fetchUser?(accessToken: string): Promise<{ login: string; avatarUrl: string | null }>;
  fetchData(params: FetchParams): Promise<RawData>;
  normalize(raw: RawData): NormalizedShape;
}