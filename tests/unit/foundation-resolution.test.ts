import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aggregateDecision,
  findCandidateHint,
  resolveResolutionMode,
} from "@/lib/engine/foundation-resolution";
import { clearCurrentStateCache } from "@/lib/connectors/github/current-state";
import { resolveDefaultBranch } from "@/lib/connectors/github/current-state";
import { openRepositoryStatePass } from "@/lib/engine/foundation-branches";
import { sharedRepositoryPassBudget } from "@/lib/engine/foundation-budget";
import type { CurrentStateEvaluation } from "@/lib/engine/foundation-predicates";

/**
 * Group B step 11 gate: the resolution pass runs in shadow mode, its decisions
 * are reportable, and it applies nothing.
 *
 * The shadow pass is only worth reviewing if its answers are the same answers
 * enforcement would act on, so these tests are written against the scenarios in
 * docs/20 section 15 rather than against the code's shape. The two halves that
 * are easy to fake, and are pinned down here:
 *
 * - "It writes nothing" is asserted against the database mock *and* against the
 *   module's source, because a pass that only avoided writes by accident would
 *   keep avoiding them for exactly one commit.
 * - "The commit is a hint, never a decision" is asserted in the Test 12 scenario,
 *   where the newest commit is a deletion that fixes nothing. A pass that gated
 *   on the candidate would resolve that cycle, which is the original defect.
 */

const { dbMock, selectQueue, mutations, updates, inserts, transactions, updateReturning, predicateFailure, insertFailure } =
  vi.hoisted(() => {
    const selectQueue: unknown[][] = [];
    const mutations: string[] = [];
    // Recorded write payloads, so the enforcement tests can assert on the exact
    // columns rather than on the fact that some update happened.
    const updates: { table: unknown; set: Record<string, unknown> }[] = [];
    const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
    const transactions: number[] = [];
    // What each guarded update's `returning` yields. A resolution is counted
    // only when its update returns a row, so this is how a test reproduces a
    // cycle that something else closed first.
    const updateReturning: { id: string }[][] = [];
    // Flipped by one test so the "a throwing predicate is contained" case can be
    // observed through the real pass instead of asserted in a comment.
    const predicateFailure = { mode: "off" };
    // Flipped so the "a lost audit line is contained" case can be observed
    // through the real pass: step 13 appends a `resolution_attempted` event for
    // every refusal, and a pass must survive losing that write.
    const insertFailure = { mode: "off" };
    const qchain = () => {
      type Chain = {
        from: () => Chain;
        leftJoin: () => Chain;
        where: () => Chain;
        orderBy: () => Chain;
        limit: () => Chain;
        returning: () => Promise<{ id: string }[]>;
        then: (resolve: (v: unknown) => void) => void;
      };
      const q: Chain = {
        from: () => q,
        leftJoin: () => q,
        where: () => q,
        orderBy: () => q,
        limit: () => q,
        returning: () => Promise.resolve(updateReturning.shift() ?? []),
        then: (resolve: (v: unknown) => void) => resolve(selectQueue.shift() ?? []),
      };
      return q;
    };
    const dbMock = {
      select: vi.fn(() => ({ from: vi.fn(() => qchain()) })),
      insert: vi.fn((table: unknown) => {
        mutations.push("insert");
        return {
          values: vi.fn((values: Record<string, unknown>) => {
            inserts.push({ table, values });
            // The `resolution_attempted` append goes through this client rather
            // than the transaction's, so this is the hook that makes a lost
            // audit line observable.
            if (insertFailure.mode === "throw") throw new Error("event write failed");
            return { onConflictDoNothing: vi.fn(() => ({ returning: vi.fn(() => []) })) };
          }),
        };
      }),
      update: vi.fn((table: unknown) => {
        mutations.push("update");
        return {
          set: vi.fn((set: Record<string, unknown>) => {
            updates.push({ table, set });
            return { where: vi.fn(() => qchain()) };
          }),
        };
      }),
      delete: vi.fn(() => {
        mutations.push("delete");
        return { where: vi.fn(() => qchain()) };
      }),
      transaction: vi.fn(async (fn: (tx: unknown) => unknown) => {
        mutations.push("transaction");
        transactions.push(1);
        // The real client hands the callback a transaction handle, not `db`
        // itself. Wrapping it in its own object is what makes "this write ran
        // inside the transaction" a real property of the test rather than an
        // accident of the mock sharing one object.
        const tx = {
          select: vi.fn(() => ({ from: vi.fn(() => qchain()) })),
          insert: vi.fn((t: unknown) => {
            mutations.push("insert");
            return {
              values: vi.fn((values: Record<string, unknown>) => {
                inserts.push({ table: t, values });
                if (insertFailure.mode === "throw") throw new Error("event write failed");
                return Promise.resolve();
              }),
            };
          }),
          update: vi.fn((t: unknown) => {
            mutations.push("update");
            return {
              set: vi.fn((set: Record<string, unknown>) => {
                updates.push({ table: t, set });
                return { where: vi.fn(() => qchain()) };
              }),
            };
          }),
        };
        return fn(tx);
      }),
    };
    return {
      dbMock,
      selectQueue,
      mutations,
      updates,
      inserts,
      transactions,
      updateReturning,
      predicateFailure,
      insertFailure,
    };
  });

vi.mock("@/lib/db", () => ({ db: dbMock }));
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

import { runFoundationResolutionPass as runPass } from "@/lib/engine/foundation-resolution";

const REPO = { owner: "octocat", repo: "Hello-World" };
const TOKEN = "token";
const REF = "0f1e2d3c4b5a69788796a5b4c3d2e1f009182736";
const COMMIT = { sha: REF, commit: { tree: { sha: "treesha1" } } };

/**
 * The commit the default branch head reports.
 *
 * Declared here rather than inline because the harness below builds the branch
 * list from it, and every assertion in this file reads it.
 */
const VERIFIED = REF;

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

interface RepoSpec {
  files: Record<string, string | null>;
  truncated?: boolean;
  /** Status every request answers with, for the verifier-failure scenarios. */
  failWith?: { status: number; headers?: Record<string, string> };
  /** The branch GitHub reports as the repository default. */
  defaultBranch?: string;
  /**
   * The branches GitHub reports, as `name -> files` overrides.
   *
   * Foundation verifies repository-wide, so a pass needs a branch list to verify.
   * A branch absent from this map is not read at all, which is how "the branch
   * that still holds the breach" is expressed in the multi-branch tests.
   *
   * Defaults to the repository's default branch alone, which is the
   * single-branch repository: correct for most of these scenarios, and explicit
   * rather than incidental so the reader can tell which tests are about branch
   * coverage and which are not.
   */
  branches?: Record<string, Record<string, string | null>>;
  /** The raw branch list, for the partial-listing and unread-listing cases. */
  branchList?: { status: number; body: unknown } | null;
  /** When set, the repo-metadata request answers with this instead. */
  defaultBranchFailsWith?: { status: number; headers?: Record<string, string> };
  /**
   * GitHub's own verdict on commit ordering, keyed `"ancestor...descendant"`.
   * Anything not listed answers `ahead`, because that is the ordinary case: a
   * verification commit that contains the detection commit.
   */
  compare?: Record<string, { status: string; mergeBase?: string }>;
  /** Every `/compare/` request answers this status, for the unverifiable cases. */
  compareFailsWith?: { status: number; headers?: Record<string, string> };
  /**
   * Per-branch tree failures, keyed by the branch head sha the listing reported.
   *
   * Needed because the tree read names the commit rather than the branch: a
   * repository whose second branch is unreadable is a distinct state from a
   * repository that has one branch, and only the first is the case the
   * repository-wide rule is about.
   */
  treesFailWith?: Record<string, { status: number; headers?: Record<string, string> }>;
}

function serveRepo(spec: RepoSpec) {
  const requests: string[] = [];
  // `failWith` describes a repository that refuses to answer verification
  // requests. The repo-metadata route is exempt: those scenarios assert that a
  // *tree* the pass could not read becomes `cannot_decide`, which requires the
  // pass to get as far as choosing a branch first.
  const refuse = () => (spec.failWith ? response(spec.failWith) : null);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input) => {
      const url = String(input);
      requests.push(url);

      // The branch list is what makes repository-wide verification possible, so
      // it is served before anything that depends on it. Each branch gets its own
      // file map, and a branch may hold files the default branch does not.
      if (url.includes("/branches")) {
        if (spec.branchList) return response(spec.branchList);
        const names = Object.keys(branchFiles(spec));
        return response({
          body: names.map((name) => ({ name, commit: { sha: branchSha(name, spec) } })),
        });
      }

      if (url.includes("/git/trees/")) {
        const refused = refuse();
        if (refused) return refused;
        // A branch head's sha is what the tree request asks for, so the served
        // tree is that branch's own file map. This is what makes "the default
        // branch is clean and the feature branch is not" expressible at all.
        const files = filesForTreeRequest(url, spec);
        const branchFailure =
          spec.treesFailWith?.[decodeURIComponent(url.split("/git/trees/")[1].split("?")[0])];
        if (branchFailure) return response(branchFailure);
        return response({
          body: {
            sha: "treesha1",
            truncated: spec.truncated ?? false,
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
        const refused = refuse();
        if (refused) return refused;
        const path = decodeURIComponent(url.split("/contents/")[1].split("?")[0]);
        // A content read names the ref it is read at, so the branch is explicit
        // here even though the tree read had to be inferred.
        const ref = url.includes("?ref=")
          ? decodeURIComponent(url.split("?ref=")[1])
          : spec.defaultBranch ?? "main";
        // A content read asks at a commit, not a branch name, so the branch is
        // looked up by the sha the listing gave that branch.
        const branchName =
          Object.keys(branchFiles(spec)).find((name) => branchSha(name, spec) === ref) ??
          (branchFiles(spec)[ref] ? ref : spec.defaultBranch ?? "main");
        const content = (branchFiles(spec)[branchName] ?? spec.files)[path];
        if (content === undefined || content === null) return response({ status: 404, body: {} });
        return response({
          body: {
            type: "file",
            encoding: "base64",
            size: Buffer.byteLength(content, "utf8"),
            sha: `b-${path}`,
            content: Buffer.from(content, "utf8").toString("base64"),
          },
        });
      }
      if (url.includes("/compare/")) {
        const refused = refuse();
        if (refused) return refused;
        if (spec.compareFailsWith) return response(spec.compareFailsWith);
        const range = decodeURIComponent(url.split("/compare/")[1]);
        const verdict = spec.compare?.[range] ?? { status: "ahead" };
        return response({
          body: {
            status: verdict.status,
            merge_base_commit: { sha: verdict.mergeBase ?? "mergebase1" },
          },
        });
      }
      if (url.includes("/commits/")) {
        // The ref resolution route is now only used to learn the *default branch*.
        // Branch heads come from the branch list, so this answers the default
        // branch's head. If the caller asked for a specific ref, it is still
        // served from COMMIT; the reader may call it only for the default branch.
        return refuse() ?? response({ body: COMMIT });
      }
      // The repo-metadata request, which is the only way the pass learns the
      // authoritative branch.
      if (spec.defaultBranchFailsWith) return response(spec.defaultBranchFailsWith);
      return response({ body: { default_branch: spec.defaultBranch ?? "main" } });
    }),
  );
  return requests;
}

/** Branch name to its file map, defaulting to the single-branch repository. */
function branchFiles(spec: RepoSpec): Record<string, Record<string, string | null>> {
  return spec.branches ?? { [spec.defaultBranch ?? "main"]: spec.files };
}

/**
 * The commit sha the branch list reports for a branch.
 *
 * The default branch reports `VERIFIED`, because every existing scenario in this
 * file reasons about the default branch's commit and should not have to learn a
 * second sha vocabulary. Non-default branches get their own, because the
 * repository-wide tests have to be able to tell two branch heads apart.
 */
function branchSha(name: string, spec: RepoSpec): string {
  return name === (spec.defaultBranch ?? "main") ? VERIFIED : `sha-${name}`;
}

/** The file map for the branch whose head sha the tree request asked for. */
function filesForTreeRequest(url: string, spec: RepoSpec): Record<string, string | null> {
  // The tree request carries `?recursive=1` and branch names contain slashes, so
  // the sha is everything up to the query string - not the rest of the URL.
  const asked = decodeURIComponent(url.split("/git/trees/")[1].split("?")[0]);
  const branches = branchFiles(spec);
  for (const [name, files] of Object.entries(branches)) {
    if (branchSha(name, spec) === asked) return files;
  }
  // A tree request for a sha this harness does not recognise: the default
  // branch's files, which is what the pre-branch-list call path asked for.
  return branches[spec.defaultBranch ?? "main"] ?? spec.files;
}

const openViolation = (over: Record<string, unknown> = {}) => ({
  id: "v1",
  foundationId: "r1",
  cycle: 1,
  rule: "No python files.",
  matchedFiles: ["scripts/tool.py"],
  firstCommitSha: "breach0000",
  detectedAt: new Date("2026-09-01T09:00:00.000Z"),
  isActive: true,
  ...over,
});

const hint = (over: Record<string, unknown> = {}) => ({
  sha: "newest0000",
  changedFiles: ["scripts/tool.py"],
  ...over,
});

interface PassOptions {
  violations?: Record<string, unknown>[];
  hints?: Record<string, unknown>[];
  mode?: string | null;
  maxContentReads?: number;
  /** Rows each guarded resolution update's `returning` yields. */
  returning?: { id: string }[][];
  /** Whether the trigger snapshot exists, which gates `resolution_snapshot_id`. */
  snapshotExists?: boolean;
}

/** Serve a repository, queue the reads, and run the pass. */
async function pass(files: Record<string, string | null>, options: PassOptions & { spec?: RepoSpec } = {}) {
  const requests = serveRepo(options.spec ?? { files });
  const mode = options.mode === undefined ? "shadow" : options.mode;
  selectQueue.push(options.violations ?? [openViolation()]);
  selectQueue.push(options.hints ?? []);
  if (mode === "path" || mode === "full") {
    // The write path asks whether the trigger snapshot exists before storing it,
    // because `resolution_snapshot_id` is a foreign key.
    selectQueue.push(options.snapshotExists === false ? [] : [{ id: "snap1" }]);
    updateReturning.push(...(options.returning ?? [[{ id: "v1" }]]));
  }
  const result = await runPass({
    projectId: "p1",
    repo: REPO,
    accessToken: TOKEN,
    triggerSnapshotId: "snap1",
    mode,
    pass: { sleep: async () => {}, ...(options.maxContentReads ? { maxContentReads: options.maxContentReads } : {}) },
  });
  return { ...result, requests };
}

/**
 * The structured line a pass prints, parsed.
 *
 * The log line is the only thing a deployed pass leaves behind, so tests that
 * care about an operator-visible fact read it from here rather than inventing a
 * field on the result. The pass emits exactly one such line, tagged.
 */
/**
 * The resolution summary lines, found by tag.
 *
 * A pass now also emits a per-pass budget line when it opens the repository, before
 * it has decided anything. That is a deliberate addition rather than noise - it is
 * the line that makes "the budget ran out" distinguishable from "the repository
 * said nothing" - but it means the resolution summary is no longer the first line
 * a pass writes, and asserting on position would couple these tests to emission
 * order rather than to content.
 */
function resolutionLogLines(): unknown[][] {
  const info = console.info as unknown as { mock?: { calls: unknown[][] } };
  return (info.mock?.calls ?? []).filter((call) =>
    String(call[0]).startsWith("[foundation:resolution:"),
  );
}

function loggedPass(): Record<string, unknown> {
  const info = console.info as unknown as { mock?: { calls: unknown[][] } };
  const tagged = (info.mock?.calls ?? []).find((call) => String(call[0]).startsWith("[foundation:resolution:"));
  if (!tagged) throw new Error("the pass emitted no structured line");
  return JSON.parse(String(tagged[1])) as Record<string, unknown>;
}

function only(result: Awaited<ReturnType<typeof pass>>) {
  expect(result.records).toHaveLength(1);
  return result.records[0];
}

beforeEach(() => {
  selectQueue.length = 0;
  mutations.length = 0;
  updates.length = 0;
  inserts.length = 0;
  transactions.length = 0;
  updateReturning.length = 0;
  predicateFailure.mode = "off";
  insertFailure.mode = "off";
  vi.stubGlobal("console", { ...console, info: vi.fn(), warn: vi.fn(), error: vi.fn() });
  delete process.env.FOUNDATION_RESOLUTION_MODE;
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearCurrentStateCache();
  delete process.env.FOUNDATION_RESOLUTION_MODE;
});

describe("Group B step 11: resolution pass in shadow mode", () => {
  describe("the mode gate is the rollback lever", () => {
    it("is off when nothing is configured", () => {
      expect(resolveResolutionMode(undefined)).toEqual({ mode: "off", requested: null });
      expect(resolveResolutionMode("")).toEqual({ mode: "off", requested: null });
    });

    it("honours all four modes of D7", () => {
      expect(resolveResolutionMode("off").mode).toBe("off");
      expect(resolveResolutionMode("shadow").mode).toBe("shadow");
      expect(resolveResolutionMode("  Shadow  ").mode).toBe("shadow");
      expect(resolveResolutionMode("path").mode).toBe("path");
      expect(resolveResolutionMode("  PATH  ").mode).toBe("path");
      expect(resolveResolutionMode("full").mode).toBe("full");
    });

    it("says out loud that full enforces nothing beyond path (step 12)", () => {
      // `full` exists for step 13, which adds a *human* action for the families
      // no repository state can decide. It is not a wider automatic mode, so an
      // operator who selects it must be told the automatic scope is unchanged -
      // otherwise the name reads as authority the pass does not have.
      const setting = resolveResolutionMode("full");
      expect(setting.mode).toBe("full");
      expect(setting.requested).toBe("full");
      expect(setting.note).toMatch(/same path-based allowlist as `path`/);
      expect(setting.note).toMatch(/human decision/);
    });

    it("reports no note for path, which needs no explanation", () => {
      expect(resolveResolutionMode("path").note).toBeUndefined();
    });

    it("treats an unrecognised value as off, because unknown is not permission", () => {
      const setting = resolveResolutionMode("resolve-everything");
      expect(setting.mode).toBe("off");
      expect(setting.note).toMatch(/Unrecognised/);
      // Step 12 widened the accepted values, so a new one invented by mistake
      // must still not become permission to resolve.
      expect(setting.note).toMatch(/"off", "shadow", "path" or "full"/);
    });

    it("does not read violations or spend a request while off", async () => {
      const result = await pass({ "src/app.ts": "x" }, { mode: "off" });

      expect(result.ran).toBe(false);
      expect(result.skippedBecause).toBe("mode_off");
      expect(result.records).toEqual([]);
      expect(result.writesApplied).toBe(0);
      // The strongest form of "off": it never even looked.
      expect(dbMock.select).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("defaults to off when the environment says nothing (docs/20 section 13, case 14)", async () => {
      const result = await pass({ "src/app.ts": "x" }, { mode: null });

      expect(result.mode).toBe("off");
      expect(result.ran).toBe(false);
      expect(result.skippedBecause).toBe("mode_off");
      expect(fetch).not.toHaveBeenCalled();
    });

    it("runs and decides in shadow mode", async () => {
      process.env.FOUNDATION_RESOLUTION_MODE = "shadow";
      const result = await pass({ "src/app.ts": "x" });

      expect(result.mode).toBe("shadow");
      expect(result.ran).toBe(true);
      expect(only(result).decision).toBe("would_resolve");
    });

    it("marks no record as applied in shadow mode, even one it would resolve", async () => {
      // `applied` is what a caller would use to say "this cycle is closed". It
      // must be absent rather than false in shadow mode, so a reader cannot tell
      // a reported decision from a written one by looking at a falsy value.
      const result = await pass({ "src/app.ts": "x" }, { mode: "shadow" });

      expect(only(result).applied).toBeUndefined();
      expect(only(result).applyError).toBeUndefined();
    });
  });

  describe("aggregation is weakest-wins", () => {
    const evaluation = (over: Partial<CurrentStateEvaluation> = {}): CurrentStateEvaluation => ({
      verdict: "satisfied",
      family: "technology_allowlist",
      summary: "ok",
      matchedFiles: [],
      examinedCandidates: 0,
      ...over,
    });

    it("resolves only when every intent holds", () => {
      const out = aggregateDecision([evaluation(), evaluation({ family: "extension_denylist" })]);
      expect(out.decision).toBe("would_resolve");
    });

    it("stays open when any intent is still violated", () => {
      // A rule can parse to several intents. Resolving because the decidable
      // half is clean would be Test 12 in a new place.
      const out = aggregateDecision([
        evaluation(),
        evaluation({
          verdict: "violated",
          family: "extension_denylist",
          summary: "docs/report.docx is still present",
          matchedFiles: ["docs/report.docx"],
        }),
      ]);
      expect(out.decision).toBe("would_stay_open");
      expect(out.offendingPaths).toEqual(["docs/report.docx"]);
    });

    it("cannot decide when any intent is unknown, even if another is violated", () => {
      const out = aggregateDecision([
        evaluation({ verdict: "violated", matchedFiles: ["a.py"] }),
        evaluation({ verdict: "inconclusive", unknownBecause: "The tree was truncated." }),
      ]);
      expect(out.decision).toBe("cannot_decide");
      expect(out.reason).toMatch(/truncated/);
    });

    it("routes an ineligible family to a human, not to a clean", () => {
      const out = aggregateDecision([
        evaluation(),
        evaluation({
          verdict: "inconclusive",
          family: "message_rule",
          ineligible: "commit_message_not_repository_state",
        }),
      ]);
      expect(out.decision).toBe("requires_human");
      expect(out.reason).toMatch(/human decision/i);
    });

    it("refuses to decide when there is no evaluation at all", () => {
      expect(aggregateDecision([]).decision).toBe("cannot_decide");
    });
  });

  describe("scenario D: the deleting commit is a hint, not proof", () => {
    const SIX = [
      "src/one.py",
      "src/two.py",
      "src/three.py",
      "src/four.js",
      "src/five.js",
      "src/six.exe",
    ];

    it("stays open while three of the six offending files remain", async () => {
      // The original failure (docs/20 Appendix A): six files breached the
      // TypeScript-only rule, a later commit deleted three of them, and the
      // cycle was treated as progress. The newest commit here is that deletion.
      const result = await pass(
        { "src/app.ts": "export {}", "src/one.py": "x", "src/two.py": "x", "src/four.js": "x" },
        {
          violations: [
            openViolation({
              rule: "The project must be written in TypeScript only.",
              matchedFiles: SIX,
            }),
          ],
          hints: [
            hint({ sha: "deletethree", changedFiles: ["src/three.py", "src/five.js", "src/six.exe"] }),
          ],
        },
      );

      const record = only(result);
      expect(record.decision).toBe("would_stay_open");
      expect(record.candidateCommitSha).toBe("deletethree");
      expect(record.offendingPaths).toHaveLength(3);
      expect(record.offendingPaths).toEqual(
        expect.arrayContaining(["src/one.py", "src/two.py", "src/four.js"]),
      );
      expect(result.counts.would_resolve).toBe(0);
    });

    it("resolves once the last offending file is gone (scenario E)", async () => {
      const result = await pass(
        { "src/app.ts": "export {}" },
        {
          violations: [
            openViolation({
              rule: "The project must be written in TypeScript only.",
              matchedFiles: SIX,
            }),
          ],
          hints: [hint({ sha: "deleteall", changedFiles: SIX })],
        },
      );

      expect(only(result).decision).toBe("would_resolve");
    });

    it("still decides when the fix is in no captured commit at all", async () => {
      // The candidate is context for a reviewer. If a pass required one, a fix
      // that landed outside the captured commit window would leave the violation
      // open forever - the mirror image of the false closure it replaces.
      const result = await pass(
        { "src/app.ts": "export {}" },
        {
          violations: [
            openViolation({
              rule: "The project must be written in TypeScript only.",
              matchedFiles: SIX,
            }),
          ],
          hints: [],
        },
      );

      const record = only(result);
      expect(record.candidateCommitSha).toBeNull();
      expect(record.decision).toBe("would_resolve");
    });
  });

  describe("current state decides, not the matched paths", () => {
    it("stays open when the file was moved rather than removed (scenario G)", async () => {
      const result = await pass({ "src/app.ts": "x", "tools/tool.py": "print(1)" });

      const record = only(result);
      expect(record.decision).toBe("would_stay_open");
      // The new path, not the previously matched one: the whole tree is searched.
      expect(record.offendingPaths).toEqual(["tools/tool.py"]);
    });

    it("resolves a rename that took the file out of the denied kind (scenario I)", async () => {
      const result = await pass(
        { "src/app.ts": "x", "tool.exe.txt": "not a binary" },
        { violations: [openViolation({ rule: "No binary files in the repository.", matchedFiles: ["tool.exe"] })] },
      );

      expect(only(result).decision).toBe("would_resolve");
    });

    it("finds a secret moved to a different file (docs/20 section 13, case 2)", async () => {
      // Candidate enumeration is tree-wide, by name vocabulary. Restricting it to
      // the previously matched path would let a moved credential resolve the
      // cycle, which is the shape of the same attack as a moved binary.
      const result = await pass(
        { "src/app.ts": "x", "config/secrets/prod.env": "API_KEY=abc123\n" },
        { violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })] },
      );

      const record = only(result);
      expect(record.decision).toBe("would_stay_open");
      expect(record.offendingPaths).toEqual(["config/secrets/prod.env"]);
      expect(record.examinedCandidates).toBe(1);
    });

    it("resolves a secret whose line is gone, having actually read the file", async () => {
      const result = await pass(
        { "src/app.ts": "x", ".env": "NODE_ENV=production\n" },
        { violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })] },
      );

      const record = only(result);
      expect(record.decision).toBe("would_resolve");
      expect(record.examinedCandidates).toBe(1);
    });

    it("never records content, only paths and counts (docs/20 section 13, case 11)", async () => {
      const result = await pass(
        { ".env": "API_KEY=supersecretvalue\n" },
        { violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })] },
      );

      const serialised = JSON.stringify(result);
      expect(serialised).not.toContain("supersecretvalue");
      expect(only(result).offendingPaths).toEqual([".env"]);
    });
  });

  describe("unknown states stay unknown", () => {
    it("cannot decide on a truncated tree (scenario J)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { spec: { files: { "src/app.ts": "x" }, truncated: true } },
      );

      const record = only(result);
      expect(record.decision).toBe("cannot_decide");
      expect(record.reason).toMatch(/truncated/i);
      expect(result.counts.would_resolve).toBe(0);
      expect(result.passCauses.map((c) => c.code)).toContain("tree_truncated");
    });

    it("cannot decide when the verifier is refused (scenario K)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { spec: { files: {}, failWith: { status: 403 } } },
      );

      expect(only(result).decision).toBe("cannot_decide");
    });

    it("cannot decide when GitHub rate-limits the pass (scenario K)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          spec: {
            files: {},
            failWith: {
              status: 429,
              headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "0" },
            },
          },
        },
      );

      const record = only(result);
      expect(record.decision).toBe("cannot_decide");
      // The pass can no longer even name the state it was going to verify, so it
      // says so instead of describing a tree it never read. The rate limit is
      // still reported as a cause rather than swallowed.
      //
      // The wording names the pass rather than a single ref, because the first
      // read a rate limit can now stop is the branch listing: the pass is
      // repository-wide, so "this ref could not be resolved" would name one
      // branch of a failure that had not got as far as choosing any.
      expect(record.reason).toMatch(/current-state pass was inconclusive/i);
      expect(result.passCauses.map((c) => c.code)).toContain("rate_limited");

      // The evaluation is reported rather than dropped. An empty list would say
      // only that nothing was decided; an `inconclusive` verdict carrying the
      // rate limit says what was attempted and why it could not be finished, which
      // is what a reviewer needs in order to tell a rate limit apart from a rule
      // that is genuinely undecidable from repository state.
      expect(record.evaluations).toHaveLength(1);
      expect(record.evaluations[0].verdict).toBe("inconclusive");
      expect(record.evaluations[0].matchedFiles).toEqual([]);
      expect(record.evaluations[0].examinedCandidates).toBe(0);
      expect(record.evaluations[0].unknownBecause).toMatch(/rate_limited/i);
      // Nothing was examined, so nothing can have been found. The count is the
      // guard against a rate limit reading as an absence of matches.
      expect(record.examinedCandidates).toBe(0);
    });

    it("cannot decide for a rule whose evaluation throws", async () => {
      // A defect in one rule must not abort the pass, and a thrown error is never
      // a reason to resolve.
      predicateFailure.mode = "throw";

      const result = await pass(
        { "src/app.ts": "x" },
        {
          violations: [
            openViolation({ id: "v1" }),
            openViolation({ id: "v2", rule: "No .docx files." }),
          ],
        },
      );

      expect(result.ran).toBe(true);
      expect(result.records).toHaveLength(2);
      expect(result.records.every((r) => r.decision === "cannot_decide")).toBe(true);
      expect(result.counts.would_resolve).toBe(0);
      expect(result.records[0].reason).toMatch(/evaluation failed/i);
    });

it("cannot decide for a rule it ran out of budget to verify", async () => {
      // The allowance has to still bind. This rule has two credential candidates
      // and the cap covers one, so the second candidate cannot be read. The
      // candidates are genuinely different files, so this is a real shortage
      // rather than the repeat that entry 95 removed.
      const result = await pass(
        {
          "src/app.ts": "x",
          "my-test/.env": "API_KEY=abc\n",
          "my-test/server.key": "-----BEGIN PRIVATE KEY-----\n",
        },
        {
          maxContentReads: 1,
          violations: [
            openViolation({
              id: "v1",
              rule: "Never commit API keys.",
              matchedFiles: ["my-test/.env"],
            }),
          ],
        },
      );

      expect(result.records).toHaveLength(1);
      expect(result.counts.cannot_decide).toBe(1);
      expect(result.counts.would_stay_open).toBe(0);
      expect(result.counts.would_resolve).toBe(0);
      const undecided = result.records.find((r) => r.decision === "cannot_decide")!;
      expect(undecided.reason).toMatch(/cap of 1 content reads/i);
    });

    it("decides two violations that need the same file from one read", async () => {
      // The counterpart to the test above, and the regression for entry 95. Two
      // open violations name the same candidate file, and the allowance only
      // covers one read. Reading it once is not a shortcut: the second violation
      // was answered from evidence the first already paid for, so neither is
      // reported as unverified.
      //
      // Both rules have to resolve to the same content family, otherwise they
      // would legitimately need different candidates.
      const result = await pass(
        { "src/app.ts": "x", ".env": "API_KEY=abc\n" },
        {
          maxContentReads: 1,
          violations: [
            openViolation({ id: "v1", rule: "Never commit API keys.", matchedFiles: [".env"] }),
            openViolation({ id: "v2", rule: "Never commit API keys.", matchedFiles: [".env"] }),
          ],
        },
      );

      expect(result.records).toHaveLength(2);
      expect(result.counts.would_stay_open).toBe(2);
      expect(result.counts.cannot_decide).toBe(0);
      expect(result.counts.would_resolve).toBe(0);
      // Decided on a real read, not waved through: the matched file is the one
      // they share, and the evidence is reported for each.
      expect(result.records.map((r) => r.evaluations[0].matchedFiles)).toEqual([
        [".env"],
        [".env"],
      ]);
    });
  });

  describe("families no repository state can decide", () => {
    it("routes a commit-message rule to a human, while a path rule decides the same tree (scenario L)", async () => {
      const files = { "src/app.ts": "x" };

      const message = only(
        await pass(files, {
          violations: [openViolation({ id: "v1", rule: "Use conventional commits." })],
        }),
      );
      const control = only(
        await pass(files, {
          violations: [openViolation({ id: "v1", rule: "No python files." })],
        }),
      );

      expect(message.decision).toBe("requires_human");
      expect(message.reason).toMatch(/human decision/i);
      expect(message.family).toBe("message_rule");
      expect(control.decision).toBe("would_resolve");
    });

    it("routes an AI rule to a human (scenario M)", async () => {
      const record = only(
        await pass(
          { "src/app.ts": "export const undocumented = 1;" },
          { violations: [openViolation({ rule: "The project must be well documented." })] },
        ),
      );

      expect(record.decision).toBe("requires_human");
      expect(record.family).toBe("ai_semantic");
    });

    it("does not let a rule's decidable half stand in for the whole rule", async () => {
      const record = only(
        await pass(
          { "src/app.ts": "x" },
          {
            violations: [
              openViolation({ rule: "No python files, and use conventional commits for every commit." }),
            ],
          },
        ),
      );

      expect(record.decision).toBe("requires_human");
    });
  });

  describe("rows the pass may not resolve", () => {
    it("parks a paused rule's breach without verifying it (scenario O)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { violations: [openViolation({ isActive: false })] },
      );

      const record = only(result);
      expect(record.decision).toBe("parked");
      expect(record.reason).toMatch(/paused/i);
      // Parked, not resolved - even though the tree would have satisfied the rule.
      expect(result.counts.would_resolve).toBe(0);
      expect(record.contentReadsUsed).toBe(0);
    });

    it("spends no request when every open breach is parked", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          violations: [openViolation({ id: "v1", isActive: false }), openViolation({ id: "v2", isActive: false })],
        },
      );

      expect(result.counts.parked).toBe(2);
      expect(result.records.every((r) => r.requestsUsed === 0)).toBe(true);
      expect(result.records.every((r) => r.verifiedCommit === null)).toBe(true);
    });

    it("cannot decide when the rule row behind the violation is gone", async () => {
      const record = only(await pass({ "src/app.ts": "x" }, { violations: [openViolation({ foundationId: null })] }));

      expect(record.decision).toBe("cannot_decide");
      expect(record.reason).toMatch(/no longer exists/i);
    });

    it("reports no open violations as its own state, not as an empty clean pass", async () => {
      const result = await pass({ "src/app.ts": "x" }, { violations: [] });

      expect(result.ran).toBe(true);
      expect(result.skippedBecause).toBe("no_open_violations");
      expect(result.records).toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  /**
   * The confirmed false clean, and what now closes it.
   *
   * The real failure: a `.exe` violation was detected at commit A, and the pass
   * verified a commit that *predated* A. That commit's tree genuinely contained
   * no `.exe` - it predated the commit that created one - so the extension
   * predicate answered "none present", the aggregator answered `would_resolve`,
   * and a live violation was about to be closed by step 12. The tree was never
   * wrong; the *question* was asked of a moment in time before the breach existed.
   *
   * The floor that closed it was an ancestry check: refuse any state that did not
   * contain the detection commit. That check is gone, and these tests say why,
   * because the guarantee it was providing is now structural.
   *
   * The false clean needed a *stale* state, and a stale state was possible
   * because the pass could be pointed at one. A ref came from the project, a
   * snapshot, or a stored branch, and whichever it was, the commit it resolved to
   * could be older than the breach. Refusing by ancestry was compensating for a
   * choice the pass was making.
   *
   * The pass no longer makes that choice. It reads the repository's *current*
   * branch heads - now, from GitHub, every one of them - so the state it reasons
   * about is the repository as it exists, not a moment chosen by the caller. A
 * breach that is still in the tree is in the tree that gets read, whatever its
   * age. Ancestry is still computed and still stored, because a reviewer wants to
   * know how the fix relates to the breach, but it no longer decides anything: it
   * cannot close a cycle on its own, and it cannot block one either.
   */
  describe("ancestry is recorded, and no longer decides", () => {
    const cleanTree = { "src/app.ts": "x", "README.md": "y" };

    it("still records the ordering when the verified commit predates the detection commit", async () => {
      const record = only(
        await pass(cleanTree, {
          violations: [openViolation({ rule: "Do not commit any .exe or .bin files.", firstCommitSha: "breachA" })],
          spec: { files: cleanTree, compare: { "breachA...0f1e2d3c4b5a69788796a5b4c3d2e1f009182736": { status: "behind" } } },
        }),
      );

      // The order is still looked up and still stored, so a proof carries the
      // relationship between the fix and the breach. What changed is that the
      // relationship no longer overrides the state that was actually read.
      expect(record.ancestry).toBe("not_descendant");
      expect(record.evaluations).not.toEqual([]);
      expect(record.decision).toBe("would_resolve");
    });

    it("still records the ordering on a diverged history", async () => {
      const record = only(
        await pass(cleanTree, {
          violations: [openViolation({ firstCommitSha: "breachA" })],
          spec: { files: cleanTree, compare: { "breachA...0f1e2d3c4b5a69788796a5b4c3d2e1f009182736": { status: "diverged" } } },
        }),
      );

      expect(record.ancestry).toBe("not_descendant");
      expect(record.decision).toBe("would_resolve");
    });

    it("resolves when the verified commit descends from the detection commit and the breach is gone", async () => {
      const record = only(
        await pass(cleanTree, {
          violations: [openViolation({ rule: "Do not commit any .exe or .bin files.", firstCommitSha: "breachA" })],
          spec: { files: cleanTree, compare: { "breachA...0f1e2d3c4b5a69788796a5b4c3d2e1f009182736": { status: "ahead" } } },
        }),
      );

      // The positive case must still work: the floor refuses old states, it does
      // not refuse fixes.
      expect(record.ancestry).toBe("descendant");
      expect(record.decision).toBe("would_resolve");
      expect(record.evaluations).not.toEqual([]);
    });

    it("stays open when the verified commit descends from detection and the breach remains", async () => {
      const dirtyTree = { "my-test/dist/Atool.exe": null, "src/app.ts": "x" };
      const record = only(
        await pass(dirtyTree, {
          violations: [openViolation({ rule: "Do not commit any .exe or .bin files.", firstCommitSha: "breachA" })],
          spec: { files: dirtyTree, compare: { "breachA...0f1e2d3c4b5a69788796a5b4c3d2e1f009182736": { status: "ahead" } } },
        }),
      );

      expect(record.ancestry).toBe("descendant");
      expect(record.decision).toBe("would_stay_open");
      expect(record.offendingPaths).toEqual(["my-test/dist/Atool.exe"]);
    });

    it("records an unknown ordering without letting it block the decision", async () => {
      const record = only(
        await pass(cleanTree, {
          violations: [openViolation({ firstCommitSha: "breachA" })],
          spec: { files: cleanTree, compareFailsWith: { status: 409 } },
        }),
      );

      // A comparison GitHub refuses leaves the ordering unknown. That is recorded
      // as unknown rather than guessed at, and it is no longer a veto: the state
      // that was read is the repository's current state, so a state GitHub would
      // not order against the breach is still the state that has to satisfy the
      // rule.
      expect(record.ancestry).toBe("unknown");
      expect(record.evaluations).not.toEqual([]);
      expect(record.decision).toBe("would_resolve");
    });

    it("resolves a tree-detected violation that carries no detection anchor", async () => {
      const record = only(
        await pass(cleanTree, { violations: [openViolation({ firstCommitSha: null })] }),
      );

      // Repository-wide detection reads branch trees, and a tree does not say
      // which commit introduced a path - GitHub's API will not answer that
      // without walking history. Refusing every anchorless violation would have
      // made branch-detected breaches unresolvable by construction: the fix would
      // land, the tree would come back clean, and the pass would decline forever
      // over a field it could never have. The evidence that replaced the anchor
      // is the file itself, read and found absent across every branch.
      expect(record.ancestry).toBeNull();
      expect(record.evaluations).not.toEqual([]);
      expect(record.decision).toBe("would_resolve");
    });

    it("keeps a branch-only breach open, which is what the anchor was standing in for", async () => {
      // The case the anchor used to protect against, in the form it can now
      // actually occur: the default branch is clean, a second branch is not.
      const record = only(
        await pass(cleanTree, {
          violations: [openViolation({ rule: "Do not commit any .exe or .bin files.", firstCommitSha: "breachA" })],
          spec: {
            files: cleanTree,
            defaultBranch: "main",
            branches: {
              main: cleanTree,
              "feature/legacy-binary": { "my-test/dist/Atool.exe": null, "src/app.ts": "x" },
            },
            compare: { "breachA...sha-feature/legacy-binary": { status: "ahead" } },
          },
        }),
      );

      // The clean default branch cannot speak for the branch that still holds the
      // breach, so the cycle stays open - with no ancestry check involved.
      expect(record.decision).toBe("would_stay_open");
      expect(record.offendingPaths).toEqual(["my-test/dist/Atool.exe"]);
      expect(record.branches.map((b) => b.name).sort()).toEqual([
        "feature/legacy-binary",
        "main",
      ]);
      expect(record.branches.every((b) => b.readable)).toBe(true);
    });

    it("spends no compare request on a parked rule", async () => {
      const result = await pass(cleanTree, {
        violations: [openViolation({ firstCommitSha: "breachA", isActive: false })],
        spec: { files: cleanTree },
      });

      expect(only(result).decision).toBe("parked");
      expect(result.requests.some((url) => url.includes("/compare/"))).toBe(false);
    });
  });

  /**
   * The other half of the fix: *which* ref is current state.
   *
   * A snapshot is not a branch. `snapshots.commit_sha` is written by two different
   * producers - GitHub's default-branch tip during sync, and a Vercel **production
   * deployment** during capture - so a newest snapshot can point at a commit on a
   * branch the project never tracked. The confirmed project had exactly that: a
   * snapshot pinned to a backup branch, seven commits behind its own tip.
   */
  describe("current state is the repository default branch, not a snapshot", () => {
    it("asks GitHub which branch is the default and verifies that one", async () => {
      const result = await pass({ "src/app.ts": "x" }, { spec: { files: { "src/app.ts": "x" }, defaultBranch: "release" } });

      expect(result.ref).toBe("release");
      expect(only(result).verifiedRef).toBe("release");
      // The branch listing reports the head sha, so the tree is read at that sha
      // and no separate ref resolution is needed to learn a fact already held.
      expect(result.requests.some((url) => url.includes("/branches?"))).toBe(true);
      expect(result.requests.some((url) => url.includes(`/git/trees/${VERIFIED}`))).toBe(true);
    });

    it("never derives the ref from a snapshot, a stored branch, or a local branch", async () => {
      const result = await pass({ "src/app.ts": "x" }, { spec: { files: { "src/app.ts": "x" }, defaultBranch: "trunk" } });

      const refRequests = result.requests.filter((url) => url.includes("/commits/"));
      expect(refRequests).toHaveLength(0);
      // Not the Vercel deployment commit, not a stored branch name, and never a
      // branch that exists only on the machine running the pass.
      for (const forbidden of ["headsha1", "feature/foundation-resolution", "backup/pre-foundation-test-cleanup"]) {
        expect(result.requests.join("\n")).not.toContain(forbidden);
      }
    });

    it("refuses the whole pass when the default branch cannot be resolved", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { spec: { files: { "src/app.ts": "x" }, defaultBranchFailsWith: { status: 404 } } },
      );

      // No authoritative ref means no authoritative state. Substituting the
      // snapshot commit here is precisely the bug being fixed, so the pass
      // reports the failure rather than guessing.
      expect(result.ran).toBe(false);
      expect(result.skippedBecause).toBe("verify_failed");
      expect(result.records).toEqual([]);
    });

    it("refuses the whole pass when GitHub will not say which branch is default", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { spec: { files: { "src/app.ts": "x" }, defaultBranchFailsWith: { status: 200, headers: {} }, defaultBranch: "" } },
      );

      expect(result.ran).toBe(false);
      expect(result.skippedBecause).toBe("verify_failed");
    });
  });

  describe("the proof a resolution would carry", () => {
    it("verifies the default branch GitHub reports, and echoes the detection anchor", async () => {
      const record = only(await pass({ "src/app.ts": "x" }));

      // The ref is the repository's own default branch, resolved at pass time and
      // then pinned to a commit, so the recorded proof stays re-checkable.
      expect(record.verifiedRef).toBe("main");
      expect(record.verifiedCommit).toBe(VERIFIED);
      expect(record.verifiedTree).toBe("treesha1");
      expect(record.triggerSnapshotId).toBe("snap1");
      // What enforcement must preserve rather than overwrite (D10).
      expect(record.firstCommitSha).toBe("breach0000");
      expect(record.detectedAt).toBe("2026-09-01T09:00:00.000Z");
      expect(record.cycle).toBe(1);
    });

    it("finds the candidate commit from the stored capture, newest first", () => {
      const hints = [
        { sha: "newer", changedFiles: ["src/app.ts"] },
        { sha: "touching", changedFiles: ["scripts/tool.py"] },
        { sha: "oldest", changedFiles: ["scripts/tool.py"] },
      ];

      expect(findCandidateHint(hints, ["scripts/tool.py"])).toBe("touching");
      expect(findCandidateHint(hints, ["docs/readme.md"])).toBeNull();
      expect(findCandidateHint(hints, [])).toBeNull();
    });
  });

  describe("shadow mode applies nothing", () => {
    it("performs no insert, update or delete while deciding", async () => {
      await pass(
        { "src/app.ts": "x", "scripts/tool.py": "print(1)", ".env": "API_KEY=abc\n" },
        {
          violations: [
            openViolation({ id: "v1" }),
            openViolation({ id: "v2", rule: "Never commit API keys.", matchedFiles: [".env"] }),
            openViolation({ id: "v3", rule: "Use conventional commits." }),
          ],
        },
      );

      expect(mutations).toEqual([]);
      expect(dbMock.insert).not.toHaveBeenCalled();
      expect(dbMock.update).not.toHaveBeenCalled();
      expect(dbMock.delete).not.toHaveBeenCalled();
      expect(dbMock.transaction).not.toHaveBeenCalled();
    });

    it("announces no attempt either, so a shadow pass writes nothing at all", async () => {
      // Step 13 adds the refusal event, and the temptation is to write it "just
      // to record that we looked". That would be wrong: shadow mode exists so a
      // pass can be run against real projects and change nothing. An audit line
      // is still a change, and a shadow pass that quietly appends to the log of
      // a live project is not shadow any more.
      await pass(
        { "src/app.ts": "x" },
        {
          violations: [
            // Two refusals, so a pass that recorded only one of them would
            // still pass a single-row assertion.
            openViolation({ id: "v1", rule: "The project must be well documented." }),
            openViolation({ id: "v2", rule: "Use conventional commits." }),
          ],
        },
      );

      expect(inserts).toEqual([]);
      expect(dbMock.insert).not.toHaveBeenCalled();
    });

    it("keeps every write inside the enforcement branch of the pass", async () => {
      // Step 12 added a write path, so the old blanket "this file contains no
      // write" guard is no longer a meaningful statement. What still has to be
      // true - and what a future change could quietly break - is that the writes
      // exist only behind the mode gate. So the guard is now structural: the only
      // statements that touch a write are inside `applyResolutions` /
      // `resolveOneViolation`, and the call site that reaches them is guarded by
      // `isEnforcementMode`, which `off` and `shadow` can never satisfy.
      const { readFileSync } = await import("node:fs");
      const source = readFileSync("lib/engine/foundation-resolution.ts", "utf8");

      // One call site of the write path, and it is inside the mode guard.
      const calls = source.match(/applyResolutions\(/g) ?? [];
      expect(calls).toHaveLength(2); // the definition and the single call site
      expect(source).toMatch(
        /isEnforcementMode\(setting\.mode\)\s*\n\s*\?\s*await applyResolutions\(/,
      );

      // Every write verb lives in the two enforcement functions only. The event
      // table is checked by its call shape, because the import sits above the
      // write path and a bare name match would only find the import.
      const writeStart = source.indexOf("export async function applyResolutions");
      expect(writeStart).toBeGreaterThan(-1);
      const beforeWritePath = source.slice(0, writeStart);
      expect(beforeWritePath).not.toMatch(/\bdb\.(insert|update|delete|transaction)\b/);
      expect(beforeWritePath).not.toContain("insert(foundationViolationEvents)");

      // Still no mail and no analytics from a resolution: a "resolved" alert for
      // a cycle that is still open is the same defect, and an auto-resolution
      // must not be reported to an owner as if a person had reviewed it.
      expect(source).not.toContain("sendSystemAlertEmail");
      expect(source).not.toMatch(/\btrackEvent\b/);
    });

    it("reports zero writes applied and leaves one structured trace", async () => {
      const result = await pass({ "src/app.ts": "x" });

      expect(result.writesApplied).toBe(0);
      expect(result.applyRefusals).toEqual([]);
      // The pass's own budget line comes first now: it is emitted when the
      // repository is opened, which is before anything is decided. The summary is
      // found by its tag rather than by position, because a pass legitimately says
      // what it cost before it says what it concluded.
      const lines = resolutionLogLines();
      expect(lines).toHaveLength(1);
      const [tag, payload] = lines[0];
      expect(tag).toBe("[foundation:resolution:shadow]");
      expect(String(payload)).toContain('"writesApplied":0');
      // The log line is for operators; it carries counts, never rule text.
      expect(String(payload)).not.toContain("No python files.");
    });
  });
});

/**
 * Group B step 12 gate: automatic resolution for the path-based families.
 *
 * The deciding is step 11's code and step 11's tests. Everything here is about
 * the moment a decision becomes a stored fact, so the assertions are about the
 * *columns* and the *event row* rather than about a return value:
 *
 * - A resolution must carry proof an auditor can re-check, so the exact
 *   `resolution_evidence` shape is asserted, including that the verified commit
 *   and tree are in it.
 * - A resolution must not be able to edit the record of the breach that caused
 *   it, so the update payload is asserted to *omit* the detection columns. An
 *   omission is only catchable this way; a test that checked they were correct
 *   would pass if they were deleted.
 * - The families that must never be closed by a machine are asserted refused,
 *   in every enforcement mode, because the allowlist is the authority.
 */
describe("Group B step 12: automatic resolution for path-based families", () => {
  describe("a conclusive path-based resolution is written with its proof", () => {
    it("closes the cycle and records the resolution columns (scenario E)", async () => {
      const result = await pass({ "src/app.ts": "x" }, { mode: "path" });

      expect(result.mode).toBe("path");
      expect(result.ran).toBe(true);
      expect(result.writesApplied).toBe(1);
      expect(only(result).applied).toBe(true);
      expect(only(result).applyError).toBeUndefined();

      expect(updates).toHaveLength(1);
      const { set } = updates[0];
      expect(set.status).toBe("resolved");
      expect(set.resolvedBy).toBe("current_state");
      expect(set.resolutionMethod).toBe("current_state");
      expect(set.resolutionCommitSha).toBe(VERIFIED);
      expect(set.resolutionSnapshotId).toBe("snap1");
      expect(set.resolvedAt).toBeInstanceOf(Date);
      expect(set.resolutionNote).toBeTruthy();
    });

    it("stores a proof that names the ref, commit, tree and ancestry", async () => {
      await pass({ "src/app.ts": "x" }, { mode: "path" });

      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      expect(proof.ref).toBe("main");
      expect(proof.verifiedCommit).toBe(VERIFIED);
      expect(proof.verifiedTree).toBe("treesha1");
      expect(proof.ancestry).toBe("descendant");
      expect(proof.detectionCommitSha).toBe("breach0000");
      expect(proof.mode).toBe("path");
      expect(proof.family).toBe("technology_denylist");
      expect(proof.decidedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      // The per-intent verdicts are stored so a reviewer can see which half of a
      // multi-intent rule carried the resolution.
      expect(proof.intents).toEqual([
        { family: "technology_denylist", verdict: "satisfied", examinedCandidates: 0, decisivePaths: [] },
      ]);
    });

    it("records what the tree walk examined, not just that it ran", async () => {
      await pass(
        { "src/app.ts": "x", "README.md": "y", "docs/guide.md": "z" },
        { mode: "path" },
      );

      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      expect(proof.pathsExamined).toBe(3);
      expect(proof.pathsSample).toEqual([]);
      expect(proof.contentReads).toBe(0);
    });

    it("never stores file content, only paths, counts and verdicts (docs/20 section 13, case 11)", async () => {
      // The file is read - it has to be, for a content family - and what it
      // contains still must not reach the database. The proof is asserted
      // against the bytes of the file that was read, which is the strongest form
      // of this: a leak would have to omit the secret but keep the innocent
      // line to go unnoticed.
      await pass(
        { "src/app.ts": "x", ".env": "NODE_ENV=production\n" },
        { mode: "path", violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })] },
      );

      expect(updates).toHaveLength(1);
      const serialised = JSON.stringify(updates[0].set);
      expect(serialised).not.toContain("NODE_ENV=production");
      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      expect(proof.family).toBe("secret_denylist");
      // A clean from a content family with zero reads would be a claim with
      // nothing behind it, so the read count is part of the proof.
      expect(proof.contentReads).toBe(1);
      expect(proof.pathsExamined).toBe(2);
    });

    it("appends exactly one resolved event, in the same transaction", async () => {
      await pass({ "src/app.ts": "x" }, { mode: "path" });

      // One transaction per resolution, so a closed cycle and its event cannot
      // disagree with each other.
      expect(transactions).toHaveLength(1);
      expect(inserts).toHaveLength(1);
      const { values } = inserts[0];
      expect(values.event).toBe("resolved");
      expect(values.violationId).toBe("v1");
      expect(values.projectId).toBe("p1");
      expect(values.cycle).toBe(1);
      expect(values.commitSha).toBe(VERIFIED);
      expect(values.method).toBe("current_state");
      expect(values.note).toBeTruthy();
      // The event carries the same proof the row does, so the history is
      // readable without joining back to a row that a later cycle may own.
      expect(values.evidence).toEqual(updates[0].set.resolutionEvidence);
    });
  });

  describe("the detection record cannot be edited by a resolution", () => {
    it("omits every detection column from the update", async () => {
      await pass({ "src/app.ts": "x" }, { mode: "path" });

      const written = Object.keys(updates[0].set);
      // docs/20 section 11.2: a resolution writes only status and `resolution_*`.
      // These are the columns that make a breach auditable, and each one is
      // named here because an accidental addition would be silent otherwise.
      for (const column of [
        "firstCommitSha",
        "latestCommitSha",
        "detectedAt",
        "detectionSnapshotId",
        "cycle",
        "commitSha",
        "evidence",
        "matchedFiles",
        "summary",
        "rule",
        "foundationId",
        "projectId",
        "snapshotId",
      ]) {
        expect(written).not.toContain(column);
      }
      expect(written.sort()).toEqual([
        "resolutionCommitSha",
        "resolutionEvidence",
        "resolutionMethod",
        "resolutionNote",
        "resolutionSnapshotId",
        "resolvedAt",
        "resolvedBy",
        "status",
        "updatedAt",
        "verdict",
      ]);
    });

    it("does not blank the detection evidence, which is what made closures unauditable", async () => {
      const result = await pass({ "src/app.ts": "x" }, { mode: "path" });

      expect(updates[0].set.evidence).toBeUndefined();
      expect(updates[0].set.commitSha).toBeUndefined();
      expect(result.writesApplied).toBe(1);
    });
  });

  describe("only the authorized families are closed by a machine", () => {
    it.each(["path", "full"] as const)("refuses a commit-message rule in %s mode (scenario L)", async (mode) => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode, violations: [openViolation({ rule: "Use conventional commits." })] },
      );

      expect(result.counts.requires_human).toBe(1);
      expect(result.counts.would_resolve).toBe(0);
      expect(result.writesApplied).toBe(0);
      // No row is touched. The only write is the `resolution_attempted` event
      // (step 13), which records *why* the cycle stayed open and changes no
      // violation state at all.
      expect(updates).toEqual([]);
      expect(inserts.map((entry) => entry.values.event)).toEqual(["resolution_attempted"]);
    });

    it("records one attempt per refused row, and not one per refused row squared", async () => {
      // Both refusal kinds, in one pass, so the count can only come out right if
      // the append happens once per record. Writing it per record *and* looping
      // over records would emit four events here and quietly multiply the audit
      // log on every pass with several breaches.
      const result = await pass(
        { "src/app.ts": "x", "scripts/tool.py": "print(1)" },
        {
          mode: "path",
          violations: [
            openViolation({ id: "v1", rule: "Use conventional commits." }),
            openViolation({ id: "v2", rule: "The project must be well documented." }),
            // Present in the tree, so this one stays open for an ordinary
            // reason rather than being refused.
            openViolation({ id: "v3", rule: "No python files.", matchedFiles: ["scripts/tool.py"] }),
          ],
        },
      );

      const events = inserts.map((entry) => entry.values);
      expect(result.counts.requires_human).toBe(2);
      expect(result.counts.would_stay_open).toBe(1);
      // Exactly the two refusals. The row that stayed open for an ordinary
      // reason needs no announcement: nothing was attempted on its behalf.
      expect(events).toHaveLength(2);
      expect(events.map((v) => v.violationId).sort()).toEqual(["v1", "v2"]);
      for (const event of events) {
        expect(event.event).toBe("resolution_attempted");
        expect(event.method).toBe("current_state");
        expect(event.note).toBeTruthy();
      }
    });

    it("keeps a failed attempt write from failing the pass", async () => {
      // The decisions and the pass log already carry the reason, so a lost audit
      // line is reported rather than allowed to fail a pass whose real work
      // succeeded. Letting the throw escape here would discard the whole run's
      // result - including every decision - over one line of bookkeeping.
      insertFailure.mode = "throw";

      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", violations: [openViolation({ rule: "Use conventional commits." })] },
      );

      // The run is still reported with its decisions intact; only the count of
      // written attempt events is short, and the log line says so.
      expect(result.counts.requires_human).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(loggedPass().resolutionAttemptedEvents).toBe(0);
    });

    it("reports the attempt count in the run's log line", async () => {
      await pass(
        { "src/app.ts": "x" },
        { mode: "path", violations: [openViolation({ rule: "Use conventional commits." })] },
      );

      // The count is deliberately not on the pass result: a caller that receives
      // the records already has the decisions, and this number exists for an
      // operator reading logs, not for the UI.
      expect(loggedPass().resolutionAttemptedEvents).toBe(1);
    });

    it("keeps rule text and file paths out of the run's log line", async () => {
      // The log line is the one thing every deployed pass emits, and it goes to
      // whatever collects stdout. The privacy contract in lib/analytics/events.ts
      // is that stored strings carry no rule text, no paths and never content -
      // so the structured line must carry counts and identifiers only, and the
      // per-violation records stay with the authorized caller.
      await pass(
        { "src/app.ts": "x", ".env": "NODE_ENV=production\n" },
        { mode: "path", violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })] },
      );

      const line = JSON.stringify(loggedPass());
      expect(line).not.toContain("Never commit API keys");
      expect(line).not.toContain(".env");
      expect(line).not.toContain("src/app.ts");
      // The identifiers it is allowed to carry.
      expect(line).toContain("openViolations");
      expect(line).toContain("counts");
    });

    it.each(["path", "full"] as const)("refuses an AI rule in %s mode (scenario M)", async (mode) => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode, violations: [openViolation({ rule: "The project must be well documented." })] },
      );

      expect(result.counts.requires_human).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      // Step 13: the refusal is announced, so the log shows the automatic
      // resolver saw this cycle and declined it. Silence would be
      // indistinguishable from a pass that never looked at it.
      expect(inserts.map((entry) => entry.values.event)).toEqual(["resolution_attempted"]);
      expect(inserts[0].values).toMatchObject({
        method: "current_state",
        evidence: { decision: "requires_human", family: "ai_semantic" },
      });
      // Announced, not closed: the event is a refusal record, so it must not
      // reuse the resolved event's vocabulary.
      expect(inserts[0].values.note).toMatch(/human/i);
    });

    it("resolves a secret rule only after actually reading the file (scenario B)", async () => {
      const result = await pass(
        { "src/app.ts": "x", ".env": "NODE_ENV=production\n" },
        {
          mode: "path",
          violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })],
        },
      );

      expect(result.writesApplied).toBe(1);
      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      expect(proof.family).toBe("secret_denylist");
      expect(proof.contentReads).toBe(1);
    });

    it("leaves a secret that is still in the tree open, however confident the rest looks", async () => {
      // docs/20 section 5.4: a secret rule is never closed on path evidence. The
      // file is still there and still holds the assignment, so the cycle stays
      // open no matter that every other signal says the repository is clean.
      const result = await pass(
        { "src/app.ts": "x", ".env": "API_KEY=abc123\n" },
        {
          mode: "path",
          violations: [openViolation({ rule: "Never commit API keys.", matchedFiles: [".env"] })],
        },
      );

      expect(result.counts.would_stay_open).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });
  });

  describe("unknown states stay open, and writing nothing is not a failure", () => {
    it("does not resolve on a truncated tree (scenario J)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", spec: { files: { "src/app.ts": "x" }, truncated: true } },
      );

      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      expect(result.applyRefusals).toEqual([]);
    });

    it("does not resolve when the verifier is refused (scenario K)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", spec: { files: { "src/app.ts": "x" }, failWith: { status: 403 } } },
      );

      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });

    it("resolves a clean repository-wide state whose commits predate the breach", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: {
            files: { "src/app.ts": "x" },
            compare: { [`breach0000...${VERIFIED}`]: { status: "behind", mergeBase: "mergebase1" } },
          },
        },
      );

      // The old ancestry floor made this a `cannot_decide`. It is now a
      // resolution, because the state read is the repository's current state and
      // the breach is absent from it. The ordering is still stored in the proof
      // for whoever reviews the closure.
      expect(result.counts.would_resolve).toBe(1);
      expect(result.writesApplied).toBe(1);
      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      expect(proof.ancestry).toBe("not_descendant");
      expect(proof.ancestryMergeBase).toBe("mergebase1");
    });

    it("does not resolve when a branch the default branch cannot speak for still breaches", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: {
            files: { "src/app.ts": "x" },
            defaultBranch: "main",
            branches: {
              main: { "src/app.ts": "x" },
              "feature/legacy-binary": { "my-test/dist/Atool.exe": null, "src/app.ts": "x" },
            },
          },
          violations: [
            openViolation({
              rule: "Do not commit any .exe or .bin files.",
              matchedFiles: ["my-test/dist/Atool.exe"],
            }),
          ],
        },
      );

      // The enforcement half of the guarantee: a clean default branch is not a
      // clean repository, so nothing is written while another branch still holds
      // the breach.
      expect(result.counts.would_stay_open).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });

    it("does not resolve when GitHub's default branch is absent from the branch list", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: {
            files: { "src/app.ts": "x" },
            defaultBranch: "main",
            // A complete, well-formed listing that names one branch, and it is
            // not the branch GitHub called the default. So the repository's
            // primary branch is never read, and every branch that *was* read is
            // clean.
            branches: { "feature/only": { "src/app.ts": "x" } },
          },
        },
      );

      // GitHub said `main` was the default and then did not list it. Resolving
      // here would close a cycle on the strength of a branch the repository does
      // not consider primary, having established nothing at all about `main`.
      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      expect(result.passCauses.map((c) => c.code)).toContain("default_branch_missing");
    });

    it("stores no proof that names the default branch while reading another one", async () => {
      const record = only(
        await pass(
          { "src/app.ts": "x" },
          {
            mode: "path",
            spec: {
              files: { "src/app.ts": "x" },
              defaultBranch: "main",
              branches: { "feature/only": { "src/app.ts": "x" } },
            },
          },
        ),
      );

      // The other half of the same defect. Before this was fixed the record
      // carried `verifiedRef: "main"` with `verifiedCommit` taken from
      // `feature/only`, because the reader fell back to "the first branch read"
      // when the default branch was missing. The proof and the tree it described
      // named different branches, and nothing downstream could tell.
      expect(record.verifiedCommit).toBeNull();
      expect(record.verifiedTree).toBeNull();
    });

    it("does not resolve when more branches exist than the pass is allowed to read", async () => {
      // A short page is the last page, so a genuinely partial listing needs a
      // full one. 100 entries exhausts the page cap: there are more branches, and
      // they are unknown.
      const fullPage = Array.from({ length: 100 }, (_, i) => ({
        name: i === 0 ? "main" : `feature/page1-${i}`,
        commit: { sha: i === 0 ? VERIFIED : `sha-p1-${i}` },
      }));
      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: {
            files: { "src/app.ts": "x" },
            defaultBranch: "main",
            branches: { main: { "src/app.ts": "x" } },
            branchList: { status: 200, body: fullPage },
          },
          violations: [
            openViolation({
              rule: "Do not commit any .exe or .bin files.",
              matchedFiles: ["my-test/dist/Atool.exe"],
            }),
          ],
        },
      );

      // The pass reports this gap and must then refuse to resolve. Recording the
      // cause while still writing the row is the worst of both: the operator sees
      // an honest warning attached to a closure that was not justified.
      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      expect(result.passCauses.map((c) => c.code)).toContain("branch_list_incomplete");
    });

    it("does not resolve when branches exist beyond the per-pass branch cap", async () => {
      const many: Record<string, Record<string, string | null>> = {
        main: { "src/app.ts": "x" },
      };
      for (let i = 0; i < 20; i += 1) many[`feature/branch-${i}`] = { "src/app.ts": "x" };

      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: { files: { "src/app.ts": "x" }, defaultBranch: "main", branches: many },
          violations: [
            openViolation({
              rule: "Do not commit any .exe or .bin files.",
              matchedFiles: ["my-test/dist/Atool.exe"],
            }),
          ],
        },
      );

      // The listing was complete here - Veben knew all 21 branches existed - but
      // it read 12. The nine it did not read are exactly where an unmerged
      // breach would live, which is the case repository-wide evaluation exists
      // to catch, so a clean reading of the first twelve says nothing about them.
      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      expect(result.passCauses.map((c) => c.code)).toContain("branch_states_incomplete");
    });

    it("still reports a breach it did read, even while the repository is incomplete", async () => {
      const many: Record<string, Record<string, string | null>> = {
        main: { "src/app.ts": "x" },
        "feature/holds-breach": { "my-test/dist/Atool.exe": null, "src/app.ts": "x" },
      };
      for (let i = 0; i < 20; i += 1) many[`feature/branch-${i}`] = { "src/app.ts": "x" };

      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: { files: { "src/app.ts": "x" }, defaultBranch: "main", branches: many },
          violations: [
            openViolation({
              rule: "Do not commit any .exe or .bin files.",
              matchedFiles: ["my-test/dist/Atool.exe"],
            }),
          ],
        },
      );

      // The downgrade is one-directional on purpose. An incomplete repository
      // makes "no breach anywhere" unknowable, but it does not make a breach that
      // was found go away, and replacing a real finding with an unknown would lose
      // the one fact the operator can act on.
      expect(result.counts.would_stay_open).toBe(1);
      expect(only(result).evaluations.some((e) => e.verdict === "violated")).toBe(true);
    });

    it("does not resolve while any branch could not be read", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          spec: {
            files: { "src/app.ts": "x" },
            defaultBranch: "main",
            branches: {
              main: { "src/app.ts": "x" },
              "feature/unreadable": { "src/app.ts": "x" },
            },
            // The second branch's tree read is refused, so the pass knows a branch
            // exists and does not know what is on it.
            treesFailWith: { "sha-feature/unreadable": { status: 403 } },
          },
        },
      );

      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      expect(result.passCauses.length).toBeGreaterThan(0);
    });

    it("leaves a still-breached rule open and writes nothing (scenarios A, D, G)", async () => {
      const result = await pass(
        { "src/app.ts": "x", "scripts/tool.py": "print(1)" },
        { mode: "path" },
      );

      expect(result.counts.would_stay_open).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
      // A still-open breach is a normal outcome, not a refusal to report.
      expect(result.applyRefusals).toEqual([]);
    });

    it("parks a paused rule without verifying it (scenario O)", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", violations: [openViolation({ isActive: false })] },
      );

      expect(result.counts.parked).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });

    it("does not resolve an orphaned violation whose rule row is gone", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", violations: [openViolation({ foundationId: null })] },
      );

      expect(result.counts.cannot_decide).toBe(1);
      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });
  });

  describe("a decided resolution that cannot be written is reported, not counted", () => {
    it("counts nothing when the guarded update matches no row", async () => {
      // The guard `status = 'open'` is what makes the write safe to run against
      // rows read at the start of the pass. A pass that reported a resolution
      // here would be claiming a closure it did not make.
      const result = await pass({ "src/app.ts": "x" }, { mode: "path", returning: [[]] });

      expect(result.writesApplied).toBe(0);
      expect(only(result).applied).toBe(false);
      expect(only(result).applyError).toMatch(/no longer open/);
      expect(result.applyRefusals).toEqual([{ violationId: "v1", reason: expect.stringMatching(/no longer open/) }]);
      // The event is only written when the update landed, so no history row can
      // describe a resolution that did not happen.
      expect(inserts).toEqual([]);
    });

    it("keeps the cycle open and reports why when the write throws", async () => {
      dbMock.transaction.mockImplementationOnce(() => {
        throw new Error("connection reset");
      });

      const result = await pass({ "src/app.ts": "x" }, { mode: "path" });

      expect(result.writesApplied).toBe(0);
      expect(only(result).applied).toBe(false);
      expect(only(result).applyError).toMatch(/could not be written: connection reset/);
      expect(result.applyRefusals).toHaveLength(1);
    });

    it("resolves the other cycles when one row's write fails", async () => {
      dbMock.transaction.mockImplementationOnce(() => {
        throw new Error("deadlock detected");
      });
      dbMock.transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => {
        mutations.push("transaction");
        transactions.push(1);
        return fn({
          insert: vi.fn((t: unknown) => ({
            values: vi.fn((values: Record<string, unknown>) => {
              inserts.push({ table: t, values });
              return Promise.resolve();
            }),
          })),
          update: vi.fn((t: unknown) => ({
            set: vi.fn((set: Record<string, unknown>) => {
              updates.push({ table: t, set });
              return { where: vi.fn(() => ({ returning: async () => [{ id: "v2" }] })) };
            }),
          })),
        });
      });

      const result = await pass(
        { "src/app.ts": "x" },
        {
          mode: "path",
          violations: [openViolation({ id: "v1" }), openViolation({ id: "v2" })],
          returning: [[], []],
        },
      );

      expect(result.writesApplied).toBe(1);
      expect(result.applyRefusals).toHaveLength(1);
      expect(result.records[0].applied).toBe(false);
      expect(result.records[1].applied).toBe(true);
    });
  });

  describe("the trigger snapshot is context, never proof", () => {
    it("stores the snapshot id when it exists", async () => {
      await pass({ "src/app.ts": "x" }, { mode: "path" });
      expect(updates[0].set.resolutionSnapshotId).toBe("snap1");
    });

    it("drops a snapshot id that no longer exists instead of losing the resolution", async () => {
      // `resolution_snapshot_id` is a foreign key, so a stale trigger id would
      // abort the transaction and cost a resolution whose proof was complete.
      // The proof does not depend on it: `verifiedCommit` and `verifiedTree` do.
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "path", snapshotExists: false },
      );

      expect(result.writesApplied).toBe(1);
      expect(updates[0].set.resolutionSnapshotId).toBeNull();
      expect(updates[0].set.resolutionCommitSha).toBe(VERIFIED);
    });
  });

  describe("full does not exceed the approved deterministic scope", () => {
    it("resolves the same families as path", async () => {
      const result = await pass({ "src/app.ts": "x" }, { mode: "full" });

      expect(result.writesApplied).toBe(1);
      const proof = updates[0].set.resolutionEvidence as Record<string, unknown>;
      // The proof names the mode that produced it, so a later reader can see
      // that selecting `full` granted nothing extra.
      expect(proof.mode).toBe("full");
    });

    it("still refuses the human-decision families under full", async () => {
      const result = await pass(
        { "src/app.ts": "x" },
        { mode: "full", violations: [openViolation({ rule: "Use conventional commits." })] },
      );

      expect(result.writesApplied).toBe(0);
      expect(updates).toEqual([]);
    });

    it("reports the mode in the trace so a deployed run is identifiable", async () => {
      await pass({ "src/app.ts": "x" }, { mode: "full" });

      const lines = resolutionLogLines();
      expect(lines[0][0]).toBe("[foundation:resolution:full]");
      expect(String(lines[0][1])).toContain('"writesApplied":1');
    });
  });
});

describe("a shared repository pass is read, not re-opened", () => {
  /** Open a real pass against the served repository, the way the scan does. */
  async function openPass(spec: RepoSpec) {
    serveRepo(spec);
    const budget = sharedRepositoryPassBudget(1);
    const defaultBranch = await resolveDefaultBranch(TOKEN, REPO, { budget });
    const reader = await openRepositoryStatePass(
      { accessToken: TOKEN, repo: REPO, defaultBranch, maxContentReads: 8 },
      budget,
    );
    return { reader, defaultBranch, budget };
  }

  it("resolves the default branch and lists the branches exactly once", async () => {
    const shared = await openPass({ files: { "src/app.ts": "x" } });
    const requests: string[] = [];
    // Re-point the stub at a recorder that keeps counting from here, so what
    // follows is this half's own traffic and not the pass that opened the reader.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        requests.push(String(input));
        const url = String(input);
        if (url.includes("/branches")) {
          return response({ body: [{ name: "main", commit: { sha: branchSha("main", { files: { "src/app.ts": "x" } }) } }] });
        }
        if (url.includes("/git/trees/")) {
          return response({
            body: {
              sha: "treesha1",
              truncated: false,
              tree: [{ path: "src/app.ts", type: "blob", sha: "b-src/app.ts", size: 1 }],
            },
          });
        }
        if (url.includes("/compare/")) return response({ body: { status: "ahead", merge_base_commit: { sha: "mergebase1" } } });
        return response({ body: { default_branch: "main" } });
      }),
    );

    selectQueue.push([openViolation()]);
    selectQueue.push([]);
    const result = await runPass({
      projectId: "p1",
      repo: REPO,
      accessToken: TOKEN,
      triggerSnapshotId: "snap1",
      mode: "shadow",
      reader: shared.reader,
      pass: { sleep: async () => {} },
    });

    // A second `resolveDefaultBranch` could answer differently if the repository
    // changed in between, and the proof would then describe a branch other than the
    // one the branch states were read from. So: no repo-metadata request at all,
    // and no second listing.
    expect(requests.filter((url) => !url.includes("/git/trees/") && !url.includes("/compare/"))).toEqual([]);
    expect(shared.reader.defaultBranch).toBe("main");
    expect(result.ran).toBe(true);
  });

  it("decides against the shared reader's own branch states", async () => {
    const spec: RepoSpec = {
      files: { "src/app.ts": "x" },
      branches: {
        main: { "src/app.ts": "x" },
        "feature/legacy": { "src/app.ts": "x", "scripts/tool.py": "print(1)" },
      },
    };
    const shared = await openPass(spec);
    // The reader was opened before anything was queued, so the queued reads below are
    // the pass re-deciding branches that are already in memory.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) => {
        const url = String(input);
        if (url.includes("/compare/")) {
          return response({ body: { status: "ahead", merge_base_commit: { sha: "mergebase1" } } });
        }
        return response({ body: {} });
      }),
    );

    selectQueue.push([openViolation({ rule: "No python files." })]);
    selectQueue.push([]);
    const result = await runPass({
      projectId: "p1",
      repo: REPO,
      accessToken: TOKEN,
      triggerSnapshotId: "snap1",
      mode: "shadow",
      reader: shared.reader,
      pass: { sleep: async () => {} },
    });

    // The breach is on a branch the shared reader already holds, so the pass finds it
    // without re-reading a tree. That is the whole point of sharing: the second half
    // does not describe the repository a second time.
    expect(result.counts.would_stay_open).toBe(1);
    expect(shared.reader.branches.map((branch) => branch.name)).toEqual([
      "main",
      "feature/legacy",
    ]);
  });

  it("charges its ancestry comparison to the shared budget", async () => {
    const shared = await openPass({ files: { "src/app.ts": "x" } });
    const before = shared.budget.requests;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input) =>
        String(input).includes("/compare/")
          ? response({ body: { status: "ahead", merge_base_commit: { sha: "mergebase1" } } })
          : response({ body: {} }),
      ),
    );

    selectQueue.push([openViolation()]);
    selectQueue.push([]);
    await runPass({
      projectId: "p1",
      repo: REPO,
      accessToken: TOKEN,
      triggerSnapshotId: "snap1",
      mode: "shadow",
      reader: shared.reader,
      pass: { sleep: async () => {} },
    });

    // A comparison answered from a different budget could succeed after the shared one
    // had already decided the repository was unreadable. Same budget, or the split
    // brain the shared pass exists to prevent.
    expect(shared.budget.requests).toBeGreaterThan(before);
  });

  it("opens a pass of its own when the caller offers none", async () => {
    const requests = serveRepo({ files: { "src/app.ts": "x" } });
    selectQueue.push([openViolation()]);
    selectQueue.push([]);

    const result = await runPass({
      projectId: "p1",
      repo: REPO,
      accessToken: TOKEN,
      triggerSnapshotId: "snap1",
      mode: "shadow",
      pass: { sleep: async () => {} },
    });

    // `null` and omitted are the same thing: this pass still works on its own, which is
    // what keeps it runnable outside a capture.
    expect(result.ran).toBe(true);
    expect(requests.some((url) => url.includes("/branches"))).toBe(true);
  });
});

/**
 * Why a cycle stayed open, on the server.
 *
 * `cannot_decide` is the correct decision - the cycle stays open rather than being
 * closed on an unknown - but nothing about it says *why* anywhere an operator can
 * read. Two causes produce the identical stored decision and have opposite fixes: a
 * repository that could not be read needs the GitHub side investigated, and a family
 * no repository state can decide needs a person, and would otherwise sit there
 * forever with no signal that it is waiting on one.
 *
 * The budget case hid best of all. A `cannot_decide` caused by Veben's own arithmetic
 * reads on the row exactly like a `cannot_decide` caused by the repository, and the
 * first one is a defect in Veben.
 */
describe("an undecided cycle says why on the server", () => {
  const UNDECIDED = "[foundation:resolution:undecided]";

  function undecidedLines(): Record<string, unknown>[] {
    const warn = console.warn as unknown as { mock?: { calls: unknown[][] } };
    return (warn.mock?.calls ?? [])
      .filter((call) => String(call[0]) === UNDECIDED)
      .map((call) => JSON.parse(String(call[1])) as Record<string, unknown>);
  }

it("names the cycles that stayed open and why", async () => {
    // A commit-message rule is not a property of any tree, so no repository state
    // can decide it and the pass declines rather than guessing. The family comes from
    // the rule text, which is why the rule is what has to change here; it resolves to
    // `ai_semantic` because that is the catch-all for a rule no deterministic
    // evaluator covers, and both are undecidable by repository state.
    const result = await pass(
      { "src/app.ts": "x" },
      { violations: [openViolation({ rule: "every commit message must start with feat" })] },
    );

    expect(result.counts.cannot_decide + result.counts.requires_human).toBe(1);
    const lines = undecidedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0].projectId).toBe("p1");
    expect(lines[0].count).toBe(1);
    const cycles = lines[0].cycles as { violationId: string; family: string; decision: string }[];
    expect(cycles[0].family).toBe("ai_semantic");
    // The reason strings are carried so an operator can see what kind of refusal
    // this is without opening the row.
    expect((lines[0].reasons as string[]).length).toBeGreaterThan(0);
  });

  it("carries identifiers and codes, never rule text or file paths", async () => {
    await pass(
      { "src/app.ts": "x" },
      { violations: [openViolation({ rule: "every commit message must start with feat" })] },
    );

    // The privacy contract in lib/analytics/events.ts holds on this line too. The
    // cycle and family names are identifiers a reviewer already has from the row;
    // nothing here would tell them anything they could not read there.
    const raw = (console.warn as unknown as { mock?: { calls: unknown[][] } })
      .mock!.calls.map((call) => String(call[1])).join("\n");
    expect(raw).not.toContain("src/app.ts");
    expect(raw).not.toContain("every commit message");
  });

  it("says nothing when every cycle was decided", async () => {
    const result = await pass({ "src/app.ts": "x" });

    expect(result.counts.would_resolve + result.counts.would_stay_open).toBeGreaterThan(0);
    expect(undecidedLines()).toEqual([]);
  });
});
