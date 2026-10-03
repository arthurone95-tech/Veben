import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCurrentStateCache } from "@/lib/connectors/github/current-state";
import { detectFoundationViolationsOnBranches } from "@/lib/engine/foundation-detect-branches";

/**
 * Repository-wide Foundation *detection*.
 *
 * Resolution was made repository-wide first, and this file pins down the half
 * that was missing. The defect it guards against is specific: detection used to
 * walk only the default branch's commit window, so a breach that existed only on
 * an unmerged branch could never be opened, and resolution would then correctly
 * refuse to close a violation detection had never seen. Both halves reported
 * success while disagreeing about what the repository is.
 *
 * The assertions are written as behaviour, not as shape. What matters is:
 *
 * - a breach on a branch nobody merged is still detected,
 * - it is ONE violation however many branches carry it (one cycle per rule),
 * - and a repository that could not be read is never reported as compliant.
 *
 * The last one is the safety property, and it is tested from both directions: an
 * unreadable branch must not erase a breach that *was* found elsewhere, and it
 * must never manufacture a clean result.
 */

const { predicateFailure } = vi.hoisted(() => ({ predicateFailure: { mode: "off" } }));

// Only the "predicate throws" scenario needs a mock; every other test runs the
// real predicates against the real served trees, because the point of this file
// is that the repository-wide wiring produces the right verdict from real files
// rather than from a scripted answer.
vi.mock("@/lib/engine/foundation-predicates", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/engine/foundation-predicates")>();
  return {
    ...actual,
    evaluateCurrentState: async (rule: string, reader: never) => {
      if (predicateFailure.mode === "throw") throw new Error("predicate exploded");
      return actual.evaluateCurrentState(rule, reader);
    },
  };
});

const REPO = { owner: "octocat", repo: "Hello-World" };
const TOKEN = "token";
const VERIFIED = "0f1e2d3c4b5a69788796a5b4c3d2e1f009182736";
const COMMIT = { sha: VERIFIED, commit: { tree: { sha: "treesha1" } } };

/**
 * Rule text the deterministic predicates accept.
 *
 * Phrased the way the resolution tests phrase it, so "a `.py` file is present"
 * is the real thing the predicate answers rather than an approximation of it.
 */
const RULE_TEXT = "No python files.";
const RULES = [{ id: "r1", rule: RULE_TEXT }];

/** A clean tree: no forbidden extension anywhere. */
const CLEAN = { "src/app.ts": "export const a = 1" };

interface RepoSpec {
  files?: Record<string, string | null>;
  defaultBranch?: string;
  /** Branch name to its file map. A branch absent here is never listed. */
  branches?: Record<string, Record<string, string | null>>;
  /** The raw branch list response, for partial-listing cases. */
  branchList?: { status: number; body: unknown } | null;
  /** When set, the repo-metadata request answers this instead. */
  defaultBranchFailsWith?: { status: number; body?: unknown; headers?: Record<string, string> };
  /** Per-branch tree failures, keyed by the head sha the listing reported. */
  treesFailWith?: Record<string, { status: number; body?: unknown; headers?: Record<string, string> }>;
  /** Every request answers this, for rate-limit cases. */
  failWith?: { status: number; headers?: Record<string, string> };
  /**
   * Serve real file bodies for `/contents/`.
   *
   * Off by default because most cases here decide on file *lists*, and a body that
   * answers changes which code path a reader takes. A case about content reads has
   * to turn it on, or the read fails as `not_found` and the budget is never reached.
   */
  serveContent?: boolean;
}

function branchFiles(spec: RepoSpec): Record<string, Record<string, string | null>> {
  return spec.branches ?? { [spec.defaultBranch ?? "main"]: spec.files ?? {} };
}

/** The default branch reports `VERIFIED`; others get a distinguishable sha. */
function branchSha(name: string, spec: RepoSpec): string {
  return name === (spec.defaultBranch ?? "main") ? VERIFIED : `sha-${name}`;
}

function response(init: { status?: number; body?: unknown; headers?: Record<string, string> } = {}): Response {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(init.headers ?? {}),
    text: async () => JSON.stringify(init.body ?? null),
    json: async () => init.body ?? null,
  } as unknown as Response;
}

function serveRepo(spec: RepoSpec) {
  const requests: string[] = [];
  // Rate limits are asserted on, so they are never short-circuited before the
  // branch list: the repo-metadata route has to answer for the pass to choose a
  // default branch at all.
  const refuse = () => (spec.failWith ? response(spec.failWith) : null);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input) => {
      const url = String(input);
      requests.push(url);

      if (url.includes("/branches")) {
        if (spec.branchList) return response(spec.branchList);
        const names = Object.keys(branchFiles(spec));
        return response({ body: names.map((name) => ({ name, commit: { sha: branchSha(name, spec) } })) });
      }
      if (url.includes("/git/trees/")) {
        const refused = refuse();
        if (refused) return refused;
        const asked = decodeURIComponent(url.split("/git/trees/")[1].split("?")[0]);
        const failure = spec.treesFailWith?.[asked];
        if (failure) return response(failure);
        const branches = branchFiles(spec);
        const files =
          Object.entries(branches).find(([name]) => branchSha(name, spec) === asked)?.[1] ??
          branches[spec.defaultBranch ?? "main"] ??
          {};
        return response({
          body: {
            sha: "treesha1",
            truncated: false,
            tree: Object.keys(files).map((path) => ({
              path,
              type: "blob",
              sha: `b-${path}`,
              size: files[path]?.length ?? 0,
            })),
          },
        });
      }
      if (url.includes("/contents/")) {
        if (!spec.serveContent) return response({ status: 404, body: {} });
        const [asked, query = ""] = url.split("/contents/")[1].split("?");
        const path = decodeURIComponent(asked);
        const ref = new URLSearchParams(query).get("ref") ?? spec.defaultBranch ?? "main";
        const branches = branchFiles(spec);
        // The reader reads at the resolved commit, not at the branch name, so the
        // ref has to be mapped back to the branch that owns that head.
        const owner = Object.keys(branches).find((name) => branchSha(name, spec) === ref);
        const body = (owner ? branches[owner] : branches[ref])?.[path];
        if (body === undefined || body === null) return response({ status: 404, body: {} });
        return response({
          body: {
            name: path.split("/").pop(),
            path,
            // GitHub returns base64 for file contents; the reader decodes it.
            content: Buffer.from(body, "utf8").toString("base64"),
            encoding: "base64",
            size: body.length,
          },
        });
      }
      if (url.includes("/commits/")) return refuse() ?? response({ body: COMMIT });
      if (spec.defaultBranchFailsWith) return response(spec.defaultBranchFailsWith);
      return response({ body: { default_branch: spec.defaultBranch ?? "main" } });
    }),
  );
  return requests;
}

async function detect(
  spec: RepoSpec = {},
  rules = RULES,
  pass: { maxContentReads?: number; maxBranches?: number } = {},
) {
  serveRepo(spec);
  return detectFoundationViolationsOnBranches({
    accessToken: TOKEN,
    repo: REPO,
    projectId: "p1",
    rules,
    pass: { sleep: async () => {}, ...pass },
  });
}

beforeEach(() => {
  predicateFailure.mode = "off";
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearCurrentStateCache();
});

describe("a breach that only exists on an unmerged branch", () => {
  it("is detected even though the default branch is clean", async () => {
    const outcome = await detect({
      branches: { main: CLEAN, feature: { "scripts/tool.py": "print(1)" } },
    });

    expect(outcome.established).toBe(true);
    expect(outcome.results).toHaveLength(1);
    expect(outcome.results[0].verdict).toBe("violated");
    // The evidence names the branch that carries the breach, which is what makes
    // the row explain itself without a row per branch.
    const branches = outcome.results[0].evidence.branches ?? [];
    expect(branches.map((b) => b.name).sort()).toEqual(["feature", "main"]);
    expect(branches.find((b) => b.name === "feature")?.readable).toBe(true);
    expect(outcome.results[0].evidence.matchedFiles).toEqual(["scripts/tool.py"]);
  });

  it("produces one result per rule, not one per branch", async () => {
    // Four branches carrying the breach, one rule. If this ever returned four
    // results, the one-open-cycle-per-rule invariant would be broken by the
    // repository-wide change and no lifecycle test would catch it.
    const outcome = await detect({
      branches: {
        main: { "a.py": "1" },
        a: { "b.py": "1" },
        b: { "c.py": "1" },
        c: { "d.py": "1" },
      },
    });

    expect(outcome.results).toHaveLength(1);
    // Four breached branches are one violation carrying four pieces of evidence.
    expect(outcome.results[0].evidence.matchedFiles.sort()).toEqual([
      "a.py",
      "b.py",
      "c.py",
      "d.py",
    ]);
    expect(outcome.results[0].verdict).toBe("violated");
    expect(outcome.results[0].evidence.branches).toHaveLength(4);
  });

  it("aggregates the same path across branches without duplicating it", async () => {
    const outcome = await detect({
      branches: {
        main: CLEAN,
        a: { "shared.py": "1" },
        b: { "shared.py": "1", "other.py": "1" },
      },
    });

    expect(outcome.results[0].evidence.matchedFiles.sort()).toEqual(["other.py", "shared.py"]);
  });
});

describe("a repository that could not be fully read", () => {
  it("is never reported as compliant", async () => {
    // The branch listing fails outright. Nothing was found, and nothing can
    // honestly be claimed about a repository that was never listed.
    const outcome = await detect({ branchList: { status: 500, body: { message: "boom" } } });

    expect(outcome.established).toBe(true);
    expect(outcome.results[0].verdict).not.toBe("satisfied");
    expect(outcome.results[0].verdict).toBe("insufficient");
  });

  it("reports insufficient rather than satisfied when the default branch is missing", async () => {
    // The listing names `other`, but GitHub reports `main` as the default, so the
    // authoritative ref was never read. The one branch that *was* read is clean -
    // and that clean result cannot stand in for a repository whose primary branch
    // nobody looked at.
    const outcome = await detect({ defaultBranch: "main", branches: { other: CLEAN } });

    expect(outcome.results[0].verdict).toBe("insufficient");
    expect(outcome.results[0].evidence.coverageComplete).toBe(false);
  });

  it("still reports a breach found without the default branch", async () => {
    // The same gap, but something was actually found on the branch that was
    // read. Absence needs the whole repository; presence does not.
    const outcome = await detect({
      defaultBranch: "main",
      branches: { other: { "a.py": "1" } },
    });

    expect(outcome.results[0].verdict).toBe("violated");
    expect(outcome.results[0].evidence.coverageComplete).toBe(false);
  });

  it("keeps a real breach even when another branch could not be read", async () => {
    // The asymmetry that makes partial coverage safe: a breach found on a
    // readable branch is a fact, and an unreadable branch elsewhere does not
    // retract it. `b`'s tree is unreadable, so it is an unknown, not a clean.
    const outcome = await detect({
      branches: { main: CLEAN, a: { "a.py": "1" }, b: { "b.py": "1" } },
      treesFailWith: { "sha-b": { status: 500, body: { message: "boom" } } },
    });

    expect(outcome.results[0].verdict).toBe("violated");
    expect(outcome.results[0].evidence.matchedFiles).toContain("a.py");
    // The gap is recorded rather than hidden, so the row says why it is only
    // partially characterised.
    expect(outcome.results[0].evidence.coverageComplete).toBe(false);
  });

  it("reports insufficient when a rate limit stops the pass", async () => {
    const outcome = await detect({
      files: CLEAN,
      failWith: { status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "60" } },
    });

    expect(outcome.results[0].verdict).not.toBe("satisfied");
  });

  it("contains a throwing predicate instead of reporting a clean scan", async () => {
    predicateFailure.mode = "throw";
    const outcome = await detect({ files: CLEAN });

    expect(outcome.results[0].verdict).not.toBe("satisfied");
    expect(outcome.results[0].verdict).toBe("insufficient");
  });

  it("reports insufficient for a rule no tree can decide", async () => {
    // A commit-message rule is not a property of any branch's file list. It must
    // come back undecided so the commit window and the model get to answer it,
    // rather than being silently satisfied by a scan that never had an opinion.
    const outcome = await detect(
      { files: CLEAN },
      [{ id: "r1", rule: "every commit message must start with feat" }],
    );

    expect(outcome.results[0].verdict).not.toBe("satisfied");
  });
});

/**
 * Why an undecided rule was undecided.
 *
 * `insufficient` was doing four unrelated jobs - a branch GitHub would not return, a
 * truncated tree, a rate limit, a ceiling Veben ran into, and a rule no tree can
 * decide - all producing the same verdict and nothing on the server. An operator
 * reading the row could not tell a repository problem from a Veben problem, and
 * those have opposite fixes.
 *
 * The budget case hid best of all. The budget funded 40 content reads while its
 * readers could spend 96, so branches past the fifth returned
 * `request_budget_exhausted` and their rules were recorded as undecided: a claim
 * about the repository that was entirely a claim about Veben's own arithmetic, with
 * no trace of it anywhere.
 */
describe("an undecided rule says why on the server", () => {
  const UNDECIDED = "[foundation:detect:undecided]";

  let warn: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    warn = vi.fn();
    vi.spyOn(console, "warn").mockImplementation(warn as unknown as typeof console.warn);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function undecidedLines(): Record<string, unknown>[] {
    return warn.mock.calls
      .filter((call) => String(call[0]) === UNDECIDED)
      .map((call) => JSON.parse(String(call[1])) as Record<string, unknown>);
  }

  it("names the rule and the cause when the repository could not be listed", async () => {
    await detect({ branchList: { status: 500, body: { message: "boom" } } });

    const lines = undecidedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0].foundationId).toBe("r1");
    expect(lines[0].reason).toBeTruthy();
    expect(lines[0].coverageComplete).toBe(false);
  });

  it("names the branch that could not be read, with its cause code", async () => {
    // A branch that could not be read is a repository-side problem, fixed on the
    // GitHub side. The line has to distinguish it from the budget case below, where
    // nothing is wrong with the repository at all.
    await detect({
      branches: { main: CLEAN, b: { "b.py": "1" } },
      treesFailWith: { "sha-b": { status: 500, body: { message: "boom" } } },
    });

    const unreadable = undecidedLines()[0].affectedBranches as {
      branch: string;
      reasons: string[];
    }[];
    expect(unreadable).toHaveLength(1);
    expect(unreadable[0].branch).toBe("b");
    expect(unreadable[0].reasons.length).toBeGreaterThan(0);
  });

  it("reports a spent allowance as Veben's ceiling, not as the repository's silence", async () => {
    // One read per branch, two candidate files per branch: the second read cannot
    // happen, so absence cannot be established and the rule is undecided. The cause
    // has to be named, because this is the case that was previously
    // indistinguishable from "the repository has nothing to say" - and the previous
    // cause was Veben's own arithmetic, which funded 40 reads against readers
    // entitled to 96.
    const outcome = await detect(
      {
        serveContent: true,
        branches: {
          main: { ".env.local": "A=1", ".env.production": "B=2" },
          a: { ".env.local": "A=1", ".env.production": "B=2" },
        },
      },
      [{ id: "r1", rule: "no hardcoded secrets may be committed" }],
      { maxContentReads: 1 },
    );

    expect(outcome.results[0].verdict).toBe("insufficient");
    const line = undecidedLines()[0];
    expect(line.foundationId).toBe("r1");
    // The whole point: the reason says a ceiling was reached, not that the
    // repository had nothing to say.
    expect(line.reason).toBe("request_budget_exhausted");
    // The counts are what make the line diagnostic rather than decorative.
    expect(line.branchesRead).toBe(2);
    expect(line.contentReadsUsed).toBe(2);
  });

  it("carries no rule text, no path and no content", async () => {
    await detect({ files: CLEAN }, [{ id: "r1", rule: RULE_TEXT }]);

    // The privacy contract in lib/analytics/events.ts holds on diagnostic lines too.
    // The branch name is the one identifier deliberately included, because a
    // diagnostic that cannot name the branch it is about is not a diagnostic.
    const raw = warn.mock.calls.map((call) => String(call[1])).join("\n");
    expect(raw).not.toContain(RULE_TEXT);
    expect(raw).not.toContain("python");
  });

  it("says nothing when the rule was decided", async () => {
    // A clean result is not an event. Logging every decided rule would drown the
    // line an operator is looking for.
    await detect({ files: { "a.py": "1" } });

    expect(undecidedLines()).toEqual([]);
  });
});

describe("what the outcome reports about coverage", () => {
  it("counts the branches it read without naming them in the causes", async () => {
    const outcome = await detect({ branches: { main: CLEAN, a: CLEAN } });

    expect(outcome.established).toBe(true);
    expect(outcome.branchesRead).toBe(2);
  });

  it("is established but undecided when the repository cannot be listed", async () => {
    // `established: false` means the pass never got off the ground; `established:
    // true` with insufficient verdicts means it read what it could and honestly
    // declined to decide. The caller has to be able to tell these apart.
    const listed = await detect({ files: { "a.ts": "1" } });
    expect(listed.established).toBe(true);

    const unreachable = await detect({ defaultBranchFailsWith: { status: 500, body: {} } });
    expect(unreachable.established).toBe(false);
    expect(unreachable.results).toEqual([]);
  });

  it("returns one result per rule so a skipped rule cannot look clean", async () => {
    const threeRules = [
      { id: "r1", rule: RULE_TEXT },
      { id: "r2", rule: RULE_TEXT },
      { id: "r3", rule: RULE_TEXT },
    ];
    const outcome = await detect({ files: CLEAN }, threeRules);

    expect(outcome.results).toHaveLength(3);
    expect(outcome.results.map((r) => r.foundationId)).toEqual(["r1", "r2", "r3"]);
  });

  it("does nothing at all when the project has no active rules", async () => {
    const requests = serveRepo({ files: CLEAN });
    const outcome = await detectFoundationViolationsOnBranches({
      accessToken: TOKEN,
      repo: REPO,
      projectId: "p1",
      rules: [],
    });

    expect(outcome.results).toEqual([]);
    expect(outcome.established).toBe(true);
    // An unconfigured project must not cost GitHub anything, and must not reach
    // out and then report "0 violations" as though it had looked.
    expect(requests).toEqual([]);
  });
});

describe("evidence hygiene", () => {
  it("records no commits for a tree-detected breach, because a tree has no introducing commit", async () => {
    const outcome = await detect({ branches: { main: CLEAN, a: { "a.py": "1" } } });

    // Guessing an anchor here would be inventing proof. Resolution treats a
    // missing anchor as informational rather than as a refusal.
    expect(outcome.results[0].evidence.firstBreachCommitSha).toBeNull();
    expect(outcome.results[0].evidence.commits).toEqual([]);
  });

  it("reports no matched files on a satisfied result", async () => {
    const outcome = await detect({ files: CLEAN });

    expect(outcome.results[0].verdict).toBe("satisfied");
    // A satisfied result carrying paths would read as a detection to anything
    // reading the evidence, and would feed the merge on a later breach.
    expect(outcome.results[0].evidence.matchedFiles).toEqual([]);
    expect(outcome.results[0].evidence.coverageComplete).toBe(true);
  });

  it("never carries repository content into the evidence", async () => {
    const outcome = await detect({
      branches: { main: CLEAN, a: { "a.py": "SECRET_CONTENT_MARKER" } },
    });

    const serialized = JSON.stringify(outcome.results[0].evidence);
    // Branch names, shas, and paths only. A secret that was read to make the
    // decision must not travel with the row.
    expect(serialized).not.toContain("SECRET_CONTENT_MARKER");
  });
});