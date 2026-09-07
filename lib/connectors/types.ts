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
}

export interface RawData {
  commits: unknown[];
  pulls: unknown[];
}

/** The standardized, Zod-validated output of a connector (docs/07 §3). */
export interface NormalizedShape {
  commits: NormalizedCommit[];
  pulls?: NormalizedPull[];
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

export interface ConnectorInterface {
  authenticate(config: AuthConfig): Promise<AuthResult>;
  /** Exchanges the OAuth authorization code for an access token. */
  exchangeCode?(code: string, config: AuthConfig): Promise<TokenResult>;
  /** Lightweight identity check used by health/status (docs/07 status endpoint). */
  fetchUser?(accessToken: string): Promise<{ login: string; avatarUrl: string | null }>;
  fetchData(params: FetchParams): Promise<RawData>;
  normalize(raw: RawData): NormalizedShape;
}