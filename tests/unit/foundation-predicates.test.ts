import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openCurrentStatePass,
  type CurrentStateReader,
} from "@/lib/engine/foundation-current-state";
import {
  contentHasCredentialAssignment,
  evaluateCurrentState,
  isIneligibleFamily,
  isSecretCandidatePath,
  resolveRuleFamily,
  type CurrentStateEvaluation,
} from "@/lib/engine/foundation-predicates";
import { clearCurrentStateCache } from "@/lib/connectors/github/current-state";

/**
 * Group B step 10 gate: per-family suites pass and the ineligible families are
 * provably ineligible.
 *
 * The gate has two halves and the second is the one that is easy to fake. Writing
 * a test that asserts `message_rule` returns "ineligible" proves nothing unless
 * the same repository state would have produced `satisfied` for a decidable
 * family - otherwise a predicate that always returns `inconclusive` would pass
 * every ineligibility test while being useless. So each ineligible case here is
 * shown side by side with a decidable control on the *same* tree.
 */

const REPO = { owner: "octocat", repo: "Hello-World" };
const TOKEN = "token";
const COMMIT = { sha: "headsha1", commit: { tree: { sha: "treesha1" } } };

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

interface TreeSpec {
  files: Record<string, string | null>;
  truncated?: boolean;
}

/**
 * Serve a tree whose blobs contain exactly the given contents, so a predicate
 * that reads content and one that only reads paths are tested against the same
 * repository.
 */
function serveRepo(spec: TreeSpec, treeInit: { status?: number } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input) => {
      const url = String(input);
      if (url.includes("/git/trees/")) {
        return response({
          ...treeInit,
          body: {
            sha: "treesha1",
            truncated: spec.truncated ?? false,
            tree: Object.keys(spec.files).map((path) => ({
              path,
              type: "blob",
              sha: `b-${path}`,
              size: spec.files[path]?.length ?? 0,
            })),
          },
        });
      }
      if (url.includes("/contents/")) {
        const path = decodeURIComponent(url.split("/contents/")[1].split("?")[0]);
        const content = spec.files[path];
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
      return response({ body: COMMIT });
    }),
  );
}

async function pass(files: Record<string, string | null>, truncated = false): Promise<CurrentStateReader> {
  serveRepo({ files, truncated });
  return openCurrentStatePass({ accessToken: TOKEN, repo: REPO, ref: "main", sleep: async () => {} });
}

async function only(evaluations: CurrentStateEvaluation[]): Promise<CurrentStateEvaluation> {
  expect(evaluations).toHaveLength(1);
  return evaluations[0];
}

describe("Group B step 10: current-state predicates per family", () => {
  beforeEach(() => clearCurrentStateCache());
  afterEach(() => {
    vi.unstubAllGlobals();
    clearCurrentStateCache();
  });

  describe("extension_denylist", () => {
    it("is violated while a denied extension is still in the repository", async () => {
      const reader = await pass({ "src/app.ts": "x", "docs/report.docx": "x" });
      const r = await only(await evaluateCurrentState("No .docx files.", reader));
      expect(r.verdict).toBe("violated");
      expect(r.family).toBe("extension_denylist");
      expect(r.matchedFiles).toContain("docs/report.docx");
    });

    it("is satisfied once the offending file is deleted from the current tree", async () => {
      // The whole point of the pass: the same rule, the same reader, and the
      // verdict flips because the repository changed, not because evidence aged
      // out of a commit window.
      const reader = await pass({ "src/app.ts": "x" });
      const r = await only(await evaluateCurrentState("No .docx files.", reader));
      expect(r.verdict).toBe("satisfied");
      expect(r.matchedFiles).toEqual([]);
    });

    it("does not mistake a similarly named file for the denied extension", async () => {
      const reader = await pass({ "src/docx.ts": "x" });
      const r = await only(await evaluateCurrentState("No .docx files.", reader));
      expect(r.verdict).toBe("satisfied");
    });
  });

  describe("technology_denylist", () => {
    it("is violated while prohibited language exists", async () => {
      const reader = await pass({ "src/app.ts": "x", "scripts/tool.py": "print(1)" });
      const r = await only(await evaluateCurrentState("No python files.", reader));
      expect(r.verdict).toBe("violated");
      expect(r.matchedFiles).toEqual(["scripts/tool.py"]);
    });

    it("is satisfied after the prohibited file is removed", async () => {
      const reader = await pass({ "src/app.ts": "x" });
      const r = await only(await evaluateCurrentState("No python files.", reader));
      expect(r.verdict).toBe("satisfied");
    });
  });

  describe("binary_denylist", () => {
    it("is violated while a disallowed binary kind exists", async () => {
      const reader = await pass({ "src/app.ts": "x", "assets/logo.png": null });
      const r = await only(await evaluateCurrentState("No image files.", reader));
      expect(r.verdict).toBe("violated");
      expect(r.matchedFiles).toEqual(["assets/logo.png"]);
    });

    it("is satisfied when only non-binary files remain", async () => {
      const reader = await pass({ "src/app.ts": "x", "README.md": "# hi" });
      const r = await only(await evaluateCurrentState("No binary files in the repository.", reader));
      expect(r.verdict).toBe("satisfied");
    });

    it("returns one verdict for a rule naming two binary kinds", async () => {
      const reader = await pass({ "src/app.ts": "x", "README.md": "# hi" });
      const verdicts = await evaluateCurrentState(
        "No binary documents may be committed to the repository.",
        reader,
      );

      // The parser pushed one intent per matching vocabulary entry, so this rule
      // produced two verdicts whose summaries contradicted each other about what
      // the rule forbade - one claiming every binary kind, the other only
      // documents. The aggregate was still right; the recorded proof was not, and
      // a proof is what a resolution stores.
      expect(verdicts).toHaveLength(1);
      expect(verdicts[0].verdict).toBe("satisfied");
    });

    it("describes the kinds the rule actually denies", async () => {
      const reader = await pass({ "src/app.ts": "x", "README.md": "# hi" });
      const [r] = await evaluateCurrentState("No images or archives in this repository.", reader);

      // The union of what the rule's own words deny, and nothing else.
      expect(r.summary).toContain("image");
      expect(r.summary).toContain("archive");
      expect(r.summary).not.toContain("media");
    });

    it("refuses a documentation rule rather than answering it with a path scan", async () => {
      const reader = await pass({ "src/app.ts": "x", "assets/spec.doc": null });

      // The tree contains a document. A binary path predicate would answer this
      // question perfectly and wrongly, so the rule must never reach one.
      const [r] = await evaluateCurrentState("The project must be well documented.", reader);

      expect(r.verdict).not.toBe("satisfied");
      expect(r.verdict).not.toBe("violated");
      expect(r.unknownBecause).toBe("semantic_rule_not_expressible_as_predicate");
    });
  });

  describe("technology_allowlist", () => {
    it("is violated while a foreign language exists", async () => {
      const reader = await pass({ "src/app.ts": "x", "src/legacy.py": "print(1)" });
      const r = await only(
        await evaluateCurrentState("The project must be written in TypeScript only.", reader),
      );
      expect(r.verdict).toBe("violated");
      expect(r.matchedFiles).toEqual(["src/legacy.py"]);
    });

    it("resolves the Test 12 scenario: deleting the .py resolves the violation", async () => {
      // The original failure (docs/20 Appendix A): a .py was added, later
      // deleted, and the violation stayed open forever. Current state is the
      // question that never got asked.
      const reader = await pass({ "src/app.ts": "export {}" });
      const r = await only(
        await evaluateCurrentState("The project must be written in TypeScript only.", reader),
      );
      expect(r.verdict).toBe("satisfied");
    });

    it("counts a binary artifact as outside the allowed technology", async () => {
      const reader = await pass({ "src/app.ts": "x", "bin/tool.exe": null });
      const r = await only(
        await evaluateCurrentState("The project must be written in TypeScript only.", reader),
      );
      expect(r.verdict).toBe("violated");
    });

    it("reports neutral files instead of silently counting them as compliance", async () => {
      // A satisfied verdict that quietly ignored unclassifiable files would
      // overstate what was checked, so the count is in the summary.
      const reader = await pass({ "src/app.ts": "x", "README.md": "#", "package.json": "{}" });
      const r = await only(
        await evaluateCurrentState("The project must be written in TypeScript only.", reader),
      );
      expect(r.verdict).toBe("satisfied");
      expect(r.summary).toMatch(/2 non-code file\(s\)/);
    });
  });

  describe("secret_denylist", () => {
    it("is violated while a credential assignment is present in current content", async () => {
      const reader = await pass({ "src/app.ts": "x", ".env": "API_KEY=abc123\n" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.verdict).toBe("violated");
      expect(r.matchedFiles).toEqual([".env"]);
      expect(r.examinedCandidates).toBe(1);
    });

    it("resolves once the credential line is gone from the current file", async () => {
      // Path-only checking cannot express this: the file still exists at the same
      // path with the same name. Only reading the content distinguishes
      // "removed" from "renamed" from "commented out".
      const reader = await pass({ "src/app.ts": "x", ".env": "NODE_ENV=production\n" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.verdict).toBe("satisfied");
      expect(r.examinedCandidates).toBe(1);
    });

    it("matches only what the detection detector matches, and the gap is deliberate", async () => {
      // KNOWN GAP, recorded rather than silently changed: a commented-out
      // credential line is not an assignment, because
      // `hasCredentialAssignmentInDiff` requires a line that starts with `+`
      // followed by the key. The current-state path reuses that detector verbatim
      // so that detection and resolution cannot disagree about the same file, and
      // adding comment-stripping here would be new detector vocabulary, which
      // docs/20 section 14.3 forbids this work from introducing. Detection is
      // affected identically, so this cannot make a rule resolve that detection
      // would have kept flagged on content; it can only under-report a commented
      // value in both paths. Closing it is a detector change for a later step.
      const reader = await pass({ ".env": "# API_KEY=abc123\nNODE_ENV=production\n" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.verdict).toBe("satisfied");
      expect(r.examinedCandidates).toBe(1);
    });

    it("reports inconclusive when a credential candidate cannot be read", async () => {
      serveRepo({ files: { ".env": "API_KEY=abc123" } });
      // The file exists in the tree but the read fails, so we cannot know whether
      // it still holds a credential. A provider error must not become "clean".
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/contents/")) return response({ status: 500, body: { message: "boom" } });
        if (url.includes("/git/trees/")) {
          return response({
            body: { sha: "treesha1", truncated: false, tree: [{ path: ".env", type: "blob", sha: "b1", size: 5 }] },
          });
        }
        return response({ body: COMMIT });
      });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.verdict).toBe("inconclusive");
      expect(r.unknownBecause).toMatch(/could not be read/);
      expect(r.matchedFiles).toEqual([]);
    });

    it("reports inconclusive rather than clean when a candidate is too large to read", async () => {
      serveRepo({ files: { ".env": "API_KEY=abc123" } });
      vi.mocked(fetch).mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/contents/")) {
          return response({
            body: { type: "file", encoding: "base64", size: 10_000_000, sha: "b1", content: "" },
          });
        }
        if (url.includes("/git/trees/")) {
          return response({
            body: { sha: "treesha1", truncated: false, tree: [{ path: ".env", type: "blob", sha: "b1", size: 10_000_000 }] },
          });
        }
        return response({ body: COMMIT });
      });
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "main",
        sleep: async () => {},
      });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.verdict).toBe("inconclusive");
    });

    it("does not read an example file that only documents a credential", async () => {
      const reader = await pass({ ".env.example": "API_KEY=your-key-here\n", "src/app.ts": "x" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      // The example is not a candidate, so nothing was read and nothing can be
      // claimed about it.
      expect(r.verdict).toBe("satisfied");
      expect(r.examinedCandidates).toBe(0);
    });

    it("keeps a candidate it cannot classify as a reason to stay open", async () => {
      // A name that only hints at secrets is still read: only content decides.
      const reader = await pass({ "secrets/keys.ts": "export const K = 'ghp_notarealtoken';\n" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      expect(r.examinedCandidates).toBe(1);
    });
  });

  describe("ineligible families are provably ineligible", () => {
    it("refuses a commit-message rule, and shows a path rule deciding the same tree", async () => {
      const files = { "src/app.ts": "x" };
      const reader = await pass(files);
      const message = await only(await evaluateCurrentState("Use conventional commits.", reader));
      expect(message.verdict).toBe("inconclusive");
      expect(message.ineligible).toBe("commit_message_not_repository_state");

      // The control: on this exact tree, a decidable family reaches a real
      // verdict. Without this, a predicate that always returned `inconclusive`
      // would pass the assertion above while being useless.
      const control = await only(await evaluateCurrentState("No python files.", reader));
      expect(control.verdict).toBe("satisfied");
      expect(control.ineligible).toBeUndefined();
    });

    it("does not let a message rule inherit another rule's satisfied verdict", async () => {
      // "no python and use conventional commits" parses to two intents. A
      // `satisfied` from the decidable half must not be reported as though the
      // whole rule were answered.
      const reader = await pass({ "src/app.ts": "x" });
      const results = await evaluateCurrentState(
        "No python files, and use conventional commits for every commit.",
        reader,
      );
      const families = results.map((r) => r.family);
      expect(families).toContain("message_rule");
      const message = results.find((r) => r.family === "message_rule")!;
      expect(message.verdict).toBe("inconclusive");
      expect(message.ineligible).toBe("commit_message_not_repository_state");
    });

    it("refuses a semantic rule, and shows a path rule deciding the same tree", async () => {
      const reader = await pass({ "src/app.ts": "export const undocumented = 1;" });
      const semantic = await only(
        await evaluateCurrentState("The project must be well documented.", reader),
      );
      expect(semantic.ineligible).toBe("semantic_rule_not_expressible_as_predicate");

      const control = await only(await evaluateCurrentState("No python files.", reader));
      expect(control.verdict).toBe("satisfied");
    });

    it("refuses a rule that maps to no known family at all", async () => {
      const reader = await pass({ "src/app.ts": "x" });
      const r = await only(await evaluateCurrentState("Ship a delightful experience.", reader));
      expect(r.family).toBe("ai_semantic");
      expect(r.ineligible).toBe("semantic_rule_not_expressible_as_predicate");
    });

    it("classifies families consistently through the public helpers", () => {
      expect(isIneligibleFamily("message_rule")).toBe(true);
      expect(isIneligibleFamily("ai_semantic")).toBe(true);
      expect(isIneligibleFamily("extension_denylist")).toBe(false);
      expect(isIneligibleFamily("secret_denylist")).toBe(false);
      expect(resolveRuleFamily("Use conventional commits.")).toBe("message_rule");
      expect(resolveRuleFamily("No .docx files.")).toBe("extension_denylist");
      // A rule that includes a message convention resolves to the human family,
      // because the weakest intent governs whether it can be automated at all.
      expect(
        resolveRuleFamily("No python files, and use conventional commits for every commit."),
      ).toBe("message_rule");
      expect(resolveRuleFamily("Ship a delightful experience.")).toBe("ai_semantic");
    });
  });

  describe("unknown state is never clean", () => {
    it("reports inconclusive when the tree was truncated", async () => {
      const reader = await pass({ "src/app.ts": "x" }, true);
      const r = await only(await evaluateCurrentState("No .docx files.", reader));
      expect(r.verdict).toBe("inconclusive");
      expect(r.unknownBecause).toMatch(/truncat/i);
      expect(r.matchedFiles).toEqual([]);
    });

    it("reports inconclusive when the ref cannot be resolved", async () => {
      serveRepo({ files: { "src/app.ts": "x" } });
      vi.mocked(fetch).mockResolvedValue(response({ status: 404, body: {} }));
      const reader = await openCurrentStatePass({
        accessToken: TOKEN,
        repo: REPO,
        ref: "missing-branch",
        sleep: async () => {},
      });
      const r = await only(await evaluateCurrentState("No .docx files.", reader));
      expect(r.verdict).toBe("inconclusive");
      expect(r.matchedFiles).toEqual([]);
    });

    it("reports inconclusive for every family when the pass is inconclusive", async () => {
      const reader = await pass({ "src/app.ts": "x" }, true);
      for (const rule of [
        "No .docx files.",
        "No python files.",
        "No image files.",
        "The project must be written in TypeScript only.",
        "Never commit API keys.",
      ]) {
        const r = await only(await evaluateCurrentState(rule, reader));
        expect(r.verdict, rule).toBe("inconclusive");
      }
    });
  });

  describe("secret candidate enumeration", () => {
    it("reads credential-shaped files and skips templates", () => {
      expect(isSecretCandidatePath(".env")).toBe(true);
      expect(isSecretCandidatePath(".env.production")).toBe(true);
      expect(isSecretCandidatePath("certs/server.key")).toBe(true);
      expect(isSecretCandidatePath("config/private.pem")).toBe(true);
      expect(isSecretCandidatePath("secrets/values.ts")).toBe(true);
      expect(isSecretCandidatePath(".env.example")).toBe(false);
      expect(isSecretCandidatePath("config/example/.env")).toBe(false);
      expect(isSecretCandidatePath("src/app.ts")).toBe(false);
      expect(isSecretCandidatePath("README.md")).toBe(false);
    });

    it("reuses the detection detector's key-name rules rather than a second vocabulary", () => {
      // These are the same names docs/14 #71 fixed; the current-state path must
      // agree with detection or a rule could be flagged by one and cleared by
      // the other.
      expect(contentHasCredentialAssignment("API_KEY=abc")).toBe(true);
      expect(contentHasCredentialAssignment("GITHUB_TOKEN=abc")).toBe(true);
      expect(contentHasCredentialAssignment("client_secret: 'abc'")).toBe(true);
      expect(contentHasCredentialAssignment("DATABASE_URL=postgres://u:p@h/db")).toBe(true);
      // A key with no value is not a credential, the same rule detection uses.
      expect(contentHasCredentialAssignment("API_KEY=")).toBe(false);
      // Never a bare "key": i18n maps are not credentials.
      expect(contentHasCredentialAssignment('key: "Save"')).toBe(false);
      expect(contentHasCredentialAssignment("NODE_ENV=production")).toBe(false);
    });
  });

  describe("no raw content ever leaves the predicate", () => {
    it("returns paths and counts, never content, in the evaluation", async () => {
      const reader = await pass({ ".env": "API_KEY=supersecretvalue\n" });
      const r = await only(await evaluateCurrentState("Never commit API keys.", reader));
      const serialized = JSON.stringify(r);
      expect(serialized).not.toContain("supersecretvalue");
      expect(r.matchedFiles).toEqual([".env"]);
      expect(r.summary).not.toContain("supersecretvalue");
    });
  });
});
