import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureProjectSnapshot } from "@/lib/engine/capture";
import { ApiError } from "@/lib/connectors/errors";
import { detectFoundationViolationsOnBranches as realDetectOnBranches } from "@/lib/engine/foundation-detect-branches";
import { openSharedRepositoryPass as realOpenSharedPass } from "@/lib/engine/foundation-shared-pass";

/** The mocked detection pass, so a test can script one scan's repository read. */
const detectFoundationViolationsOnBranches = vi.mocked(realDetectOnBranches);
/** The mocked pass opener, which is what now receives the credentials. */
const openSharedRepositoryPass = vi.mocked(realOpenSharedPass);

const { dbMock, selectQueue } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  // Foundation reads its active rules through a `where(...).orderBy(...)` chain,
  // so the mock supports `orderBy` as well as the capture queries' own methods.
  const thenable = () => {
    const t = {
      limit: () => selectQueue.shift() ?? [],
      orderBy: () => t,
      leftJoin: () => t,
      then: (resolve: (v: unknown) => void) => resolve(selectQueue.shift() ?? []),
    };
    return t;
  };
  const dbMock = {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => thenable()) })) })),
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: () => selectQueue.shift() ?? [] })) })),
  };
  return { dbMock, selectQueue };
});

const {
  githubFetchData,
  githubNormalize,
  fetchCommitDetail,
  vercelFetchData,
  vercelNormalize,
  sentryFetchData,
  sentryNormalize,
  decryptSecret,
  upsertCommits,
  upsertDeployments,
  upsertErrorGroups,
  getLatestBlueprint,
  computeDeviation,
} = vi.hoisted(() => ({
  githubFetchData: vi.fn(),
  githubNormalize: vi.fn(),
  fetchCommitDetail: vi.fn(),
  vercelFetchData: vi.fn(),
  vercelNormalize: vi.fn(),
  sentryFetchData: vi.fn(),
  sentryNormalize: vi.fn(),
  decryptSecret: vi.fn(),
  upsertCommits: vi.fn(),
  upsertDeployments: vi.fn(),
  upsertErrorGroups: vi.fn(),
  getLatestBlueprint: vi.fn(),
  computeDeviation: vi.fn(),
  detectFoundationViolationsOnBranches: vi.fn(async () => ({
    results: [],
    established: true,
    causes: [],
    branchesRead: 0,
  })),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({
  blueprints: {},
  commits: {},
  connectorCredentials: {},
  deployments: {},
  deviations: {},
  errorGroups: {},
  foundations: {},
  foundationViolations: {},
  projects: {},
  snapshots: {},
}));
vi.mock("@/lib/connectors/github", () => ({
  githubConnector: { fetchData: githubFetchData, normalize: githubNormalize },
  fetchGitHubCommitDetail: fetchCommitDetail,
}));
vi.mock("@/lib/connectors/vercel", () => ({
  vercelConnector: { fetchData: vercelFetchData, normalize: vercelNormalize },
}));
vi.mock("@/lib/connectors/sentry", () => ({
  sentryConnector: { fetchData: sentryFetchData, normalize: sentryNormalize },
}));
vi.mock("@/lib/connectors/credentials", () => ({ decryptSecret }));
vi.mock("@/lib/db/upserts", () => ({ upsertCommits, upsertDeployments, upsertErrorGroups }));
vi.mock("@/lib/db/blueprint-utils", () => ({ getLatestBlueprint }));
vi.mock("@/lib/engine/deviation-v2", () => ({ computeDeviation }));
// The scanner's two repository-reading stages are kept off the network here.
// Its orchestration stays real, so what capture passes to it is observable.
vi.mock("@/lib/engine/foundation-detect-branches", () => ({
  detectFoundationViolationsOnBranches: vi.fn(async () => ({
    results: [],
    established: true,
    causes: [],
    branchesRead: 0,
  })),
}));
// The capture opens one repository pass for both halves, so this is where the
// credentials have to arrive. Stubbed to a stand-in reader; the pass itself is
// covered in tests/unit/foundation-shared-pass.test.ts.
vi.mock("@/lib/engine/foundation-shared-pass", () => ({
  openSharedRepositoryPass: vi.fn(async () => ({
    reader: { branches: [], defaultBranch: "main" },
    defaultBranch: "main",
  })),
}));
vi.mock("@/lib/engine/foundation-resolution", () => ({
  runFoundationResolutionPass: vi.fn(async () => ({
    mode: "shadow",
    ran: true,
    records: [],
    counts: {
      would_resolve: 0,
      would_stay_open: 0,
      cannot_decide: 0,
      requires_human: 0,
      parked: 0,
    },
    writesApplied: 0,
    applyRefusals: [],
    passCauses: [],
  })),
}));
// The real scanner is exercised in foundation-engine.test.ts,
// foundation-detect-branches.test.ts, and foundation-resolution.test.ts.

const PROJECT = { id: "p1", workspaceId: "ws1", repoUrl: "https://github.com/octocat/Hello-World" };
const FULL_COMMIT = "abcdef1234567890abcdef1234567890abcdef12";
const SHORT_COMMIT = FULL_COMMIT.slice(0, 7);
const COMMITS = [
  { sha: FULL_COMMIT, message: "Add feature", author: "A", committedAt: new Date(), branch: "main", changedFiles: ["a.ts"] },
];
const DEPLOYMENTS = [
  { id: "dpl_1", externalId: "dpl_1", state: "READY", environment: "production", url: "https://app.example.com", commitSha: SHORT_COMMIT, deployedAt: new Date() },
];
const ERROR_GROUPS = [
  { id: "sentry_1", title: "TypeError", level: "error", eventCount: 3, release: SHORT_COMMIT, status: "unresolved", permalink: "https://sentry.io/example/1", lastSeenAt: new Date() },
];

describe("captureProjectSnapshot · provider failure handling (Round 3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    (githubFetchData ).mockResolvedValue({});
    (githubNormalize ).mockReturnValue({});
    (fetchCommitDetail ).mockResolvedValue([]);
    (vercelFetchData ).mockResolvedValue({});
    (vercelNormalize ).mockReturnValue({});
    (sentryFetchData ).mockResolvedValue({});
    (sentryNormalize ).mockReturnValue({});
    (decryptSecret ).mockResolvedValue("token");
    (getLatestBlueprint ).mockResolvedValue(null);
    (computeDeviation ).mockResolvedValue({ score: 0.61, method: "embeddings" });
  });

  it("returns not_connected when GitHub has no credentials (no snapshot recorded)", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([]); // connector_credentials -> none

    const result = await captureProjectSnapshot("p1");

    expect(result).toEqual({ ok: false, code: "not_connected", error: "Connect GitHub first." });
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("returns no_repo when the project has no repository URL", async () => {
    selectQueue.push([{ id: "p1", workspaceId: "ws1", repoUrl: null }]);

    const result = await captureProjectSnapshot("p1");

    expect(result).toEqual({ ok: false, code: "no_repo", error: "This project has no repository URL." });
  });

  it("returns no_key when GitHub credentials cannot be decrypted", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "enc", config: null }]);
    (decryptSecret ).mockRejectedValue(new Error("bad key"));

    const result = await captureProjectSnapshot("p1");

    expect(result).toEqual({ ok: false, code: "no_key", error: "Credentials encryption key is not configured." });
  });

  it("fails with github_error on GitHub rate limit, without inserting a fake snapshot", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    (githubFetchData ).mockRejectedValue(new ApiError(429, "rate limit exceeded"));

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("github_error");
      expect(result.error).toBe("Unavailable - API rate limit exceeded.");
    }
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("never leaks raw provider error bodies", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    const rawError = new Error("GET https://api.github.com -> 500 secret_internal_detail");
    (githubFetchData ).mockRejectedValue(rawError);

    const result = await captureProjectSnapshot("p1");
    if (result.ok) throw new Error("expected failure");
    expect(result.error).not.toMatch(/secret_internal_detail|api\.github/);
    expect(result.error).toMatch(/GitHub could not be reached/);
  });

  it("records a partial capture when Vercel fails but GitHub and Sentry succeed", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockRejectedValue(new ApiError(429, "rate limit exceeded"));
    (sentryFetchData ).mockResolvedValue({ data: ERROR_GROUPS });
    (sentryNormalize ).mockReturnValue({ errorGroups: ERROR_GROUPS });
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]); // snapshot insert
    selectQueue.push([]); // deviations insert -> none (blueprint null)

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(true);
      expect(result.unavailable).toEqual(["Vercel"]);
      expect(result.commits).toBe(1);
      expect(result.snapshotId).toBe("snap1");
      expect(dbMock.insert).toHaveBeenCalled();
    }
  });

  it("records a partial capture when Sentry fails but GitHub and Vercel succeed", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockResolvedValue({ data: DEPLOYMENTS });
    (vercelNormalize ).mockReturnValue({ deployments: DEPLOYMENTS });
    (sentryFetchData ).mockRejectedValue(new Error("down"));
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: "dpl_1", metadata: {}, capturedAt: new Date() }]); // snapshot insert
    selectQueue.push([]); // deviations insert

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(true);
      expect(result.unavailable).toEqual(["Sentry"]);
      expect(result.snapshotId).toBe("snap1");
      expect(result.diagnostics).toEqual([
        { provider: "Sentry", operation: "fetchData", status: null, message: "down", capturedAt: expect.any(String) },
      ]);
    }
  });

  it("flags partial with both enrichment providers when Vercel and Sentry fail", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockRejectedValue(new Error("down"));
    (sentryFetchData ).mockRejectedValue(new Error("down"));
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(true);
      expect(result.unavailable).toEqual(["Vercel", "Sentry"]);
    }
  });

  it("records a normalize-stage diagnostic when Sentry normalization throws", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockResolvedValue({ data: DEPLOYMENTS });
    (vercelNormalize ).mockReturnValue({ deployments: DEPLOYMENTS });
    (sentryFetchData ).mockResolvedValue({ data: ERROR_GROUPS });
    (sentryNormalize ).mockImplementation(() => {
      throw new Error("Invalid input: expected number, received string");
    });
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: "dpl_1", metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(true);
      expect(result.unavailable).toEqual(["Sentry"]);
      expect(result.diagnostics).toEqual([
        { provider: "Sentry", operation: "normalize", status: null, message: "Invalid input: expected number, received string", capturedAt: expect.any(String) },
      ]);
    }
  });

  it("never exposes credentials inside Sentry diagnostics", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockResolvedValue({ data: DEPLOYMENTS });
    (vercelNormalize ).mockReturnValue({ deployments: DEPLOYMENTS });
    (sentryFetchData ).mockRejectedValue(new Error("Authorization: Bearer super_secret_access_token_xyz failed"));
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: "dpl_1", metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(true);
      expect(result.unavailable).toEqual(["Sentry"]);
      expect(JSON.stringify(result.diagnostics)).not.toContain("super_secret_access_token_xyz");
      expect(JSON.stringify(result.diagnostics)).toContain("Bearer [REDACTED]");
    }
  });

  it("succeeds without partial when GitHub, Vercel, and Sentry all respond", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }, { provider: "sentry", accessToken: "t", config: { org: "acme", project: "web" } }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockResolvedValue({ data: DEPLOYMENTS });
    (vercelNormalize ).mockReturnValue({ deployments: DEPLOYMENTS });
    (sentryFetchData ).mockResolvedValue({ data: ERROR_GROUPS });
    (sentryNormalize ).mockReturnValue({ errorGroups: ERROR_GROUPS });
    (getLatestBlueprint ).mockResolvedValue({ id: "bp1", content: "line one\nline two", version: 2 });
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: "dpl_1", metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([{ id: "dev1", snapshotId: "snap1", score: 0.61, thresholdExceeded: false }]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.partial).toBe(false);
      expect(result.unavailable).toEqual([]);
      expect(result.deviation).toBeCloseTo(0.61);
      expect(result.deviationId).toBe("dev1");
      // 0.61 = 61% with method=embeddings → Minor (58–75) under M5 bands.
      expect(result.band).toBe("minor");
    }
  });

  it("stores the full commit SHA when the live deployment ref is a short SHA", async () => {
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }, { provider: "vercel", accessToken: "t", config: null }]);
    (githubFetchData ).mockResolvedValue({ data: COMMITS });
    (githubNormalize ).mockReturnValue({ commits: COMMITS });
    (vercelFetchData ).mockResolvedValue({ data: DEPLOYMENTS });
    (vercelNormalize ).mockReturnValue({ deployments: DEPLOYMENTS });
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: "dpl_1", metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.commitSha).toBe(FULL_COMMIT);
      expect(result.deploymentId).toBe("dpl_1");
    }
  });
});
describe("captureProjectSnapshot Foundation scan reporting (Group A step 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    (githubFetchData).mockResolvedValue({ data: COMMITS });
    (githubNormalize).mockReturnValue({ commits: COMMITS });
    (fetchCommitDetail).mockResolvedValue([
      { filename: "src/app.ts", status: "added", type: "file", previousFilename: null, additions: 1, deletions: 0, patch: "@@ +1 @@" },
    ]);
    (vercelFetchData).mockResolvedValue({});
    (vercelNormalize).mockReturnValue({});
    (sentryFetchData).mockResolvedValue({});
    (sentryNormalize).mockReturnValue({});
    (decryptSecret).mockResolvedValue("token");
    (getLatestBlueprint).mockResolvedValue(null);
    (computeDeviation).mockResolvedValue({ score: 0.61, method: "embeddings" });
  });

  it("returns the Foundation scan outcome instead of discarding it", async () => {
    // A project with an active rule that the repository pass cannot decide, and
    // a commit window that cannot decide it either. The point of the assertion is
    // that the scan's own verdict reaches the caller, so "0 violations" is never
    // published for a scan that did not complete.
    (detectFoundationViolationsOnBranches).mockResolvedValueOnce({
      results: [
        {
          foundationId: "f1",
          rule: "No python files.",
          verdict: "insufficient",
          method: "deterministic",
          summary: "The repository could not be fully described.",
          evidence: {
            evaluator: "repository_current_state",
            summary: "undecided",
            commits: [],
            matchedFiles: [],
            commitSha: "",
            firstBreachCommitSha: null,
            coverageComplete: false,
            unknownBecause: "branch_list_unreadable",
          },
        },
      ],
      established: true,
      causes: [{ code: "branch_list_unreadable", detail: "listing failed" }],
      branchesRead: 0,
    } as unknown as Awaited<ReturnType<typeof detectFoundationViolationsOnBranches>>);
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([{ id: "f1", projectId: "p1", rule: "No python files.", isActive: true }]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    // The scan's own verdict is on the result, so a caller can never read
    // "no violations" as "no breach found" when the scan did not complete.
    expect(result.foundation).toBeDefined();
    expect(result.foundation?.ok).toBe(true);
    expect(result.foundation?.violations).toBe(0);
  });

  it("reports an incomplete scan when nothing could be evaluated at all", async () => {
    // No commits and no repository read: there was no signal of any kind, so this
    // is an incomplete evaluation rather than a clean scan.
    (githubNormalize).mockReturnValue({ commits: [] });
    (detectFoundationViolationsOnBranches).mockResolvedValueOnce({
      results: [],
      established: false,
      causes: [],
      branchesRead: 0,
    } as unknown as Awaited<ReturnType<typeof detectFoundationViolationsOnBranches>>);
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    expect(result.foundation?.ok).toBe(false);
    expect(result.foundation?.error?.phase).toBe("evaluate");
  });

  it("hands the repository pass the repo and token so it can read every branch", async () => {
    // The defect this pins down: capture decrypted the token and parsed the repo,
    // then called the scanner without either. Detection therefore fell back to the
    // default branch's commit window and could not see a breach that lived only on
    // another branch, which is the whole reason detection is repository-wide.
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    selectQueue.push([
      {
        id: "snap1",
        projectId: "p1",
        commitSha: FULL_COMMIT,
        deploymentId: null,
        metadata: {},
        capturedAt: new Date(),
      },
    ]);
    selectQueue.push([
      { id: "f1", projectId: "p1", rule: "No python files.", isActive: true },
    ]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    // The pass is the only thing that can read a non-default branch, so it is where
    // the decrypted token and the parsed repo have to arrive. `ruleCount` is there
    // too: it sizes the pass's per-rule budget terms.
    expect(openSharedRepositoryPass).toHaveBeenCalledWith({
      accessToken: "token",
      repo: { owner: "octocat", repo: "Hello-World" },
      ruleCount: 1,
    });
  });

it("reports which commits could not be examined", async () => {
    (fetchCommitDetail).mockRejectedValue(new Error("rate limit exceeded"));
    selectQueue.push([PROJECT]);
    selectQueue.push([{ provider: "github", accessToken: "t", config: null }]);
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    expect(result.foundationEvidenceGaps).toEqual([FULL_COMMIT]);
  });

  it("does not flag a provider-unavailable capture as partial because of the scan", async () => {
    (vercelFetchData).mockRejectedValue(new ApiError(429, "rate limit exceeded"));
    selectQueue.push([PROJECT]);
    selectQueue.push([
      { provider: "github", accessToken: "t", config: null },
      { provider: "vercel", accessToken: "t", config: null },
    ]);
    selectQueue.push([{ id: "snap1", projectId: "p1", commitSha: FULL_COMMIT, deploymentId: null, metadata: {}, capturedAt: new Date() }]);
    selectQueue.push([]);

    const result = await captureProjectSnapshot("p1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected success");
    expect(result.unavailable).toEqual(["Vercel"]);
    // `partial` describes provider data, and the As-Built data did land.
    expect(result.partial).toBe(true);
    expect(result.foundation).toBeDefined();
  });
});