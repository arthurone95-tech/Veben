import type {
  AuthConfig,
  AuthResult,
  ConnectorInterface,
  FetchParams,
  NormalizedShape,
  RawData,
  TokenResult,
} from "../types";
import { z } from "zod";
import { NormalizedShapeSchema, GitHubRepoUrlSchema } from "../schemas";
import { githubGet } from "./http";

/**
 * GitHub Connector (docs/02 Module B, docs/07 §1, docs/08 §2).
 * The app only reads commit and PR data; it never performs write operations.
 * Veben only reads public repository data. Classic OAuth has no read-only
 * scope for private repos (that would require broad `repo`, which contradicts
 * the read-only principle), so we request the minimal scope `read:user`.
 * Private-repo access is intentionally never granted.
 */
const GITHUB_LOGIN = process.env.GITHUB_LOGIN_BASE ?? "https://github.com/login/oauth";

export const GITHUB_SCOPES = ["read:user"] as const;

export const githubConnector: ConnectorInterface = {
  async authenticate(config: AuthConfig): Promise<AuthResult> {
    const url = new URL(`${GITHUB_LOGIN}/authorize`);
    url.searchParams.set("client_id", config.clientId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("state", config.state);
    url.searchParams.set("scope", config.scopes.join(" "));
    url.searchParams.set("response_type", "code");
    return { url: url.toString() };
  },

  async exchangeCode(code: string, config: AuthConfig): Promise<TokenResult> {
    if (!config.clientSecret) throw new Error("GITHUB_CLIENT_SECRET is not configured");
    const res = await fetch(`${GITHUB_LOGIN}/access_token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.redirectUri,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      token_type?: string;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(`GitHub OAuth failed: ${data.error ?? "unknown"} (${data.error_description ?? ""})`);
    }
    const accountRes = await githubGet<{ login: string }>("/user", data.access_token);
    return { accessToken: data.access_token, account: accountRes.login, refreshToken: null };
  },

  async fetchUser(accessToken: string) {
    const user = await githubGet<{ login: string; avatar_url?: string }>("/user", accessToken);
    return { login: user.login, avatarUrl: user.avatar_url ?? null };
  },

  async fetchData(params: FetchParams): Promise<RawData> {
    if (!params.repo) throw new Error("GitHub connector requires a repository");
    const { owner, repo } = params.repo;
    const perPage = params.perPage ?? 25;
    const commitParams = new URLSearchParams({ per_page: String(perPage) });
    const targetSha = params.sha;
    if (targetSha) commitParams.append("sha", targetSha);
    const [commits, pulls] = await Promise.all([
      githubGet<unknown[]>(`/repos/${owner}/${repo}/commits?${commitParams.toString()}`, params.accessToken),
      githubGet<unknown[]>(`/repos/${owner}/${repo}/pulls?state=all&per_page=${perPage}`, params.accessToken),
    ]);
    return { commits, pulls, branch: params.branch ?? null };
  },

  normalize(raw: RawData): NormalizedShape {
    interface RawCommit {
      sha: string;
      html_url: string;
      commit?: {
        message?: string;
        author?: { name?: string; date?: string };
      };
      author?: { login?: string } | null;
      parents?: unknown[];
    }
    interface RawPull {
      id: number;
      number: number;
      title: string;
      html_url: string;
      state: string;
      head?: { sha?: string };
      user?: { login?: string } | null;
      body?: string | null;
    }

    const commits = (Array.isArray(raw.commits) ? raw.commits : []).map((c, idx) => {
      const commit = c as RawCommit;
      const firstLine = (commit.commit?.message ?? "").split("\n")[0] ?? "";
      return {
        id: commit.sha ?? `commit-${idx}`,
        sha: commit.sha ?? "",
        message: firstLine,
        author: commit.commit?.author?.name ?? commit.author?.login ?? "unknown",
        timestamp: commit.commit?.author?.date ? new Date(commit.commit.author.date) : new Date(),
        repo: "",
        branch: raw.branch ?? "",
        changed_files: [],
        raw_url: commit.html_url ?? "",
      };
    });

    const pulls = (Array.isArray(raw.pulls) ? raw.pulls : []).map((p, idx) => {
      const pull = p as RawPull;
      return {
        id: String(pull.id ?? idx),
        number: pull.number ?? idx,
        title: pull.title ?? "",
        description: pull.body ?? "",
        state: pull.state ?? "",
        sha: pull.head?.sha ?? "",
        author: pull.user?.login ?? "unknown",
        repo: "",
        raw_url: pull.html_url ?? "",
      };
    });

    return NormalizedShapeSchema.parse({ commits, pulls });
  },
};

/**
 * A file changed by a commit, with the diff excerpt (Code node of the trace).
 *
 * `status`, `type`, and `previousFilename` are the signals the Foundation
 * evaluators need to tell an addition from a deletion and a move from a
 * creation. They used to be discarded at this boundary, so a `git rm` looked
 * exactly like a `git add` (docs/20 Group A step 1).
 */
export interface CommitFileInfo {
  filename: string;
  status: CommitFileStatus;
  /** "file" | "dir" | "submodule" | "symlink" - directories carry no content. */
  type: CommitFileType;
  /** Set only for `renamed`: where the file came from. */
  previousFilename: string | null;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** GitHub's documented `files[].status` values. */
export const COMMIT_FILE_STATUSES = [
  "added",
  "removed",
  "modified",
  "renamed",
  "copied",
  "changed",
  "unchanged",
] as const;
export type CommitFileStatus = (typeof COMMIT_FILE_STATUSES)[number];

/** GitHub's documented `files[].type` values. */
export const COMMIT_FILE_TYPES = ["file", "dir", "submodule", "symlink"] as const;
export type CommitFileType = (typeof COMMIT_FILE_TYPES)[number];

export const PATCH_CAP_PER_FILE = 1024;

/**
 * Validated shape of one entry in the commit-detail `files` array.
 *
 * `filename` is the only field that must be present: it is the identity of the
 * entry, and an entry without it cannot be reasoned about. Every other field is
 * tolerant, because GitHub omits `patch` for binary blobs and truncates it for
 * large ones, and because an unrecognized enum value (a new status) must degrade
 * to "changed"/"file" rather than fail a scan the app already performed.
 * Status therefore never silently means "added".
 */
export const CommitFileInfoSchema = z.object({
  filename: z.string().min(1),
  status: z.enum(COMMIT_FILE_STATUSES).catch("changed"),
  type: z.enum(COMMIT_FILE_TYPES).catch("file"),
  previous_filename: z.string().min(1).nullable().optional(),
  additions: z.number().catch(0),
  deletions: z.number().catch(0),
  patch: z.string().nullable().optional(),
});

/**
 * Validated shape of the commit-detail response (docs/04 Validation).
 *
 * `files` is required, not defaulted: GitHub always returns it, so its absence
 * means the response is not a commit detail at all. Defaulting it to `[]` would
 * hand the evaluators "this commit changed nothing" for a response that was
 * never read.
 */
export const GitHubCommitDetailSchema = z.object({
  files: z.array(z.unknown()),
});

function toCommitFileInfo(raw: unknown): CommitFileInfo | null {
  const parsed = CommitFileInfoSchema.safeParse(raw);
  if (!parsed.success) return null;
  const f = parsed.data;
  let patch = f.patch ?? null;
  if (patch && patch.length > PATCH_CAP_PER_FILE) {
    patch = patch.slice(0, PATCH_CAP_PER_FILE);
  }
  return {
    filename: f.filename,
    status: f.status,
    type: f.type,
    previousFilename: f.previous_filename ?? null,
    additions: f.additions,
    deletions: f.deletions,
    patch,
  };
}

/**
 * Fetch a single commit's changed files (read-only; docs/07 §3). Used by the
 * Inspect "Code" node and by the Foundation evidence builder. Patch excerpts
 * are capped by the caller before storage.
 *
 * The response is validated at this boundary. A shape Veben cannot read is an
 * error, never an empty file list: an empty list would be indistinguishable
 * from "this commit touched nothing", which is exactly the false-clean signal
 * that made Foundation scanning lie (docs/20 Group A step 1).
 */
export async function fetchGitHubCommitDetail(
  accessToken: string,
  repo: { owner: string; repo: string },
  sha: string,
): Promise<CommitFileInfo[]> {
  const res = await githubGet<unknown>(
    `/repos/${repo.owner}/${repo.repo}/commits/${encodeURIComponent(sha)}`,
    accessToken,
  );
  const parsed = GitHubCommitDetailSchema.safeParse(res);
  if (!parsed.success) {
    // A plain Error, not ApiError: the request succeeded, so there is no
    // provider status to report. The message is a fixed string, so nothing
    // from the response body can reach a log or a stored diagnostic.
    throw new Error("GitHub returned a commit-detail response Veben could not read.");
  }
  return parsed.data.files.map(toCommitFileInfo).filter((f): f is CommitFileInfo => f !== null);
}

export { resolveDefaultBranch, listRepositoryBranches } from "./current-state";
export { GitHubRepoUrlSchema };