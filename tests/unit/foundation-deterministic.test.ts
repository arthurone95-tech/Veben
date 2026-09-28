import { describe, expect, it } from "vitest";
import {
  PATCH_CAP_PER_FILE,
  capPatchPerFile,
  evaluateRuleDeterministic,
  extensionOf,
  hasCredentialAssignmentInDiff,
  parseRuleIntents,
  type ScannableCommit,
} from "@/lib/engine/foundation-evaluators";
import type { CommitFileStatus, CommitFileType } from "@/lib/connectors/github";

const commit = (sha: string, message: string, changedFiles: string[]): ScannableCommit => ({
  sha,
  message,
  changedFiles,
});

const commitD = (
  sha: string,
  message: string,
  changedFileDiffs: Record<string, string | null>,
): ScannableCommit => ({
  sha,
  message,
  changedFiles: Object.keys(changedFileDiffs),
  changedFileDiffs,
});

describe("parseRuleIntents", () => {
  it("maps a secrets denial to the secret evaluator", () => {
    const kinds = parseRuleIntents("never commit api keys").map((i) => i.kind);
    expect(kinds).toContain("secret_denylist");
  });

  it("maps a technology allowlist for 'only' phrasing", () => {
    const intents = parseRuleIntents("the project must use TypeScript only");
    expect(intents).toHaveLength(1);
    expect(intents[0].kind).toBe("technology_allowlist");
    expect(intents[0].allowedTechnologies).toEqual(["typescript"]);
  });

  it("maps a technology deny list for negative phrasing", () => {
    const intents = parseRuleIntents("never use Python");
    expect(intents[0].kind).toBe("technology_denylist");
    expect(intents[0].deniedTechnologies).toEqual(["python"]);
  });

  it("maps explicit extension denials", () => {
    const intents = parseRuleIntents("no .docx or .pdf files");
    expect(intents[0].kind).toBe("extension_denylist");
    expect(intents[0].extensions).toEqual(["docx", "pdf"]);
  });

  it("maps explicit extension denials for auxiliary-verb negation phrasing", () => {
    const intents = parseRuleIntents("Do not commit any .exe or .bin files.");
    expect(intents[0].kind).toBe("extension_denylist");
    expect(intents[0].extensions).toEqual(["exe", "bin"]);
  });

  it("keeps negated rules without a known vocabulary unmapped", () => {
    expect(parseRuleIntents("code must not be empty")).toEqual([]);
  });

  it("maps binary/archive denials", () => {
    const intents = parseRuleIntents("no binary files allowed");
    expect(intents[0].kind).toBe("binary_denylist");
    expect(intents[0].binaryKinds).toContain("archive");
  });

  it("maps a conventional-commit rule to the message evaluator", () => {
    const kinds = parseRuleIntents("use conventional commits").map((i) => i.kind);
    expect(kinds).toContain("message_rule");
  });

  it("leaves semantic rules unmapped", () => {
    expect(parseRuleIntents("the app must work without an internet connection")).toEqual([]);
  });
});

describe("extensionOf", () => {
  it("returns the lowercase extension without the dot", () => {
    expect(extensionOf("SRC/App.TSX")).toBe("tsx");
  });

  it("treats dotfiles as extensionless", () => {
    expect(extensionOf(".env")).toBe("");
  });
});

describe("evaluateRuleDeterministic — secrets", () => {
  const rule = "never commit api keys";

  it("violates when a real-looking credential file is committed", () => {
    const result = evaluateRuleDeterministic(rule, [
      commit("a1b2c3", "chore: commit production credentials", ["config/credentials.json"]),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual(["config/credentials.json"]);
    expect(result.evidence.commitSha).toBe("a1b2c3");
  });

  it("does not treat an .env file as a credential by name alone", () => {
    // docs/14 #67: a file name is not evidence. A nested `.env.production`
    // holding nothing but ordinary settings is not a credential violation.
    const result = evaluateRuleDeterministic(rule, [
      commit("b2c3d4", "chore: wire env", ["services/gateway/.env.production"]),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("violates when an .env file actually contains a credential assignment", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("b2c3d5", "chore: wire env", {
        "services/gateway/.env.production": `@@ -0,0 +1,1 @@
+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["services/gateway/.env.production"]);
  });

  it("does not treat an .env file with only ordinary settings as a credential", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("c9d0e1", "chore: add defaults", {
        ".env": `@@ -0,0 +1,1 @@
+FOO=bar`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag a message mention — a mention is not a breach", () => {
    // Regression for docs/14 #65: the old engine keyword-matched the message.
    const result = evaluateRuleDeterministic(rule, [
      commit("c3d4e5", "feat: add api key rotation feature", ["src/auth/service.ts"]),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag template or example files", () => {
    const result = evaluateRuleDeterministic(rule, [
      commit("d4e5f6", "chore: document config", ["config/api-keys.example.json"]),
    ]);
    expect(result.verdict).toBe("satisfied");
  });

  it("reports the worst verdict across commits", () => {
    const result = evaluateRuleDeterministic(rule, [
      commit("e5f6a7", "feat: add api key rotation feature", ["src/auth/service.ts"]),
      commit("f6a7b8", "chore: commit production credentials", ["config/credentials.json"]),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["config/credentials.json"]);
  });
});

describe("evaluateRuleDeterministic — technology", () => {
  const allowlistRule = "the project must use TypeScript only";

  it("violates when a document binary is added under a TS-only rule", () => {
    const result = evaluateRuleDeterministic(allowlistRule, [
      commit("a1b2c3", "chore: add spec", ["docs/report.docx"]),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["docs/report.docx"]);
  });

  it("is satisfied when only allowed source files are added", () => {
    const result = evaluateRuleDeterministic(allowlistRule, [
      commit("b2c3d4", "feat: add component", ["src/components/Button.tsx"]),
    ]);
    expect(result.verdict).toBe("satisfied");
  });

  it("violates the deny list for an added Python file", () => {
    const result = evaluateRuleDeterministic("never use Python", [
      commit("c3d4e5", "feat: add tooling", ["scripts/run.py"]),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["scripts/run.py"]);
  });
});

describe("evaluateRuleDeterministic — binaries, extensions, messages", () => {
  it("violates for a zip under a no-binary rule", () => {
    const result = evaluateRuleDeterministic("no binary files in the repository", [
      commit("a1b2c3", "chore: ship bundle", ["dist/app.zip"]),
    ]);
    expect(result.verdict).toBe("violated");
  });

  it("violates for a forbidden extension", () => {
    const result = evaluateRuleDeterministic("no .docx files", [
      commit("b2c3d4", "docs: add report", ["docs/report.docx"]),
    ]);
    expect(result.verdict).toBe("violated");
  });

  it("violates for a non-conventional commit message", () => {
    const result = evaluateRuleDeterministic("use conventional commits", [
      commit("c3d4e5", "added stuff", []),
    ]);
    expect(result.verdict).toBe("violated");
  });

  it("satisfies a conventional commit", () => {
    const result = evaluateRuleDeterministic("use conventional commits", [
      commit("d4e5f6", "feat: add login page", []),
    ]);
    expect(result.verdict).toBe("satisfied");
  });
});

describe("evaluateRuleDeterministic — bounded diff evidence", () => {
  const rule = "API keys must never be committed to the repository.";

  it("violates when a diff adds a credential assignment under an otherwise-unremarkable filename", () => {
    // Test A (docs/14 #66): the path alone ("test-secret.txt") is not a
    // recognized credential file, but the already-fetched diff proves a
    // committed API-key assignment.
    const result = evaluateRuleDeterministic(rule, [
      commitD("78e759fb777b1a595e880eab8d2dea300715cc4f", "we test", {
        "test-secret.txt": `@@ -0,0 +1,1 @@
+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual(["test-secret.txt"]);
    expect(result.evidence.commitSha).toBe("78e759fb777b1a595e880eab8d2dea300715cc4f");
  });

  it("recognizes several credential assignment shapes in a diff", () => {
    expect(hasCredentialAssignmentInDiff("+GITHUB_TOKEN=ghp_fake\n+x")) .toBe(true);
    expect(hasCredentialAssignmentInDiff('+"client_secret": "abc123"')).toBe(true);
    expect(hasCredentialAssignmentInDiff("+apikey: fake\n")).toBe(true);
    expect(hasCredentialAssignmentInDiff("+API_KEY")).toBe(false); // no value
    expect(hasCredentialAssignmentInDiff("+key: \"Save\"")).toBe(false); // i18n, not a credential
    expect(hasCredentialAssignmentInDiff("+tokenize: true")).toBe(false); // word extends "token"
    expect(hasCredentialAssignmentInDiff("+++ b/config/api-keys.example.json")).toBe(false); // header
  });

  it("does not flag an unrelated commit whose diff is clean (no false positive)", () => {
    // Test B.
    const result = evaluateRuleDeterministic(rule, [
      commitD("a1b2c3", "docs: plan refinements", {
        "docs/project-plan.md": `@@ -1,3 +1,4 @@
 core plan
+added a milestone for the mobile experience
 next steps`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag prose that merely mentions api keys in a clean diff", () => {
    // A mention in the diff is not an assignment and must stay satisfied.
    const result = evaluateRuleDeterministic(rule, [
      commitD("b2c3d4", "docs: explain key rotation", {
        "docs/project-plan.md": "+API keys must be rotated every 90 days.",
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("still ignores template/example files even when their diff assigns a key", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("c3d4e5", "chore: document config", {
        "config/api-keys.example.json": "+API_KEY=CHANGE_ME",
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
  });

  it("caps over-long diff excerpts before inspecting them", () => {
    const longPatch = `+API_KEY=${"x".repeat(3000)}`;
    const capped = capPatchPerFile(longPatch);
    expect(capped).toHaveLength(PATCH_CAP_PER_FILE);
    expect(hasCredentialAssignmentInDiff(capped ?? "")).toBe(true);
    expect(capPatchPerFile(null)).toBeNull();
  });
});

describe("evaluateRuleDeterministic — Test 9 env templates (docs/14 #67)", () => {
  const rule = "Don't commit real credentials";

  it("does not flag .env.example holding placeholders", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("5992b3ad9754c305e31cf33bcb3faf223a01de67", "test: credential template guard", {
        "my-test/config/example/.env.example": `@@ -0,0 +1,1 @@
+API_KEY=CHANGE_ME`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag a nested example .env that contains no credential", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("8be3b3229d20a457462788d723f3350f5ef6a4e3", "test: credential template guard for env", {
        "my-test/config/example/.env": `@@ -0,0 +1,1 @@
+# local overrides`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag a plain .env with no diff evidence at all", () => {
    const result = evaluateRuleDeterministic(rule, [
      commit("2f5cd766f2c3799ffebfc612f79936d94bcd4367", "test: capped diff evidence", ["my-test/.env"]),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("still violates a plain .env that adds a real-looking credential", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("2f5cd766f2c3799ffebfc612f79936d94bcd4367", "chore: wire env", {
        "my-test/.env": `@@ -0,0 +1,1 @@
+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["my-test/.env"]);
  });

  it("still violates a credential assignment under an unremarkable filename", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("0d1e2f3a4b5c6d7e8f90123456789012345678", "we test", {
        "my-test/test-secret.txt": `@@ -0,0 +1,1 @@
+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["my-test/test-secret.txt"]);
  });

  it("reproduces the whole Test 9 commit set as satisfied", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("8be3b3229d20a457462788d723f3350f5ef6a4e3", "test: credential template guard for env", {
        "my-test/config/example/.env": `@@ -0,0 +1,1 @@
+# local overrides`,
      }),
      commitD("5992b3ad9754c305e31cf33bcb3faf223a01de67", "test: credential template guard", {
        "my-test/config/example/.env.example": `@@ -0,0 +1,1 @@
+API_KEY=CHANGE_ME`,
      }),
      commitD("2f5cd766f2c3799ffebfc612f79936d94bcd4367", "test: capped diff evidence", {
        "my-test/.env": `@@ -0,0 +1,1 @@
+FOO=bar`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("keeps the finding when a .env commit really does add a credential", () => {
    // The counterpart guard: relaxing the file name must not blind the rule.
    const result = evaluateRuleDeterministic(rule, [
      commitD("2f5cd766f2c3799ffebfc612f79936d94bcd4367", "chore: wire env", {
        "my-test/.env": `@@ -0,0 +1,1 @@
+FOO=bar
+GITHUB_TOKEN=ghp_test_only_not_real`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["my-test/.env"]);
  });
});

describe("evaluateRuleDeterministic — DATABASE_URL is a credential (docs/14 #71)", () => {
  const rule = "Don't commit real credentials";
  // Clearly fake, non-routable value used only to exercise the detector.
  const FAKE = "postgres://user:password@host/db";

  it("violates for a .env file that adds a connection string", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("a1b2c3d4", "chore: wire database", {
        ".env": `@@ -0,0 +1,1 @@
+DATABASE_URL=${FAKE}`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual([".env"]);
  });

  it("violates for a non-.env file that adds a connection string", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("b2c3d4e5", "chore: document local setup", {
        "config/connection.txt": `@@ -0,0 +1,1 @@
+DATABASE_URL=${FAKE}`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["config/connection.txt"]);
  });

  it("does not treat an empty DATABASE_URL= as a credential", () => {
    // The name alone is not a credential; without a value there is nothing
    // committed to leak.
    const result = evaluateRuleDeterministic(rule, [
      commitD("c3d4e5f6", "chore: add defaults", {
        ".env": `@@ -0,0 +1,1 @@
+DATABASE_URL=`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("does not flag a .env.example placeholder connection string", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("d4e5f6a7", "test: credential template guard", {
        "config/.env.example": `@@ -0,0 +1,1 @@
+DATABASE_URL=postgres://user:password@localhost:5432/app`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("keeps existing API_KEY detection intact", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("e5f6a7b8", "chore: wire env", {
        ".env": `@@ -0,0 +1,1 @@
+API_KEY=TEST_ONLY_NOT_A_REAL_SECRET`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual([".env"]);
  });

  it("keeps an ordinary FOO=bar .env satisfied", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("f6a7b8c9", "chore: add defaults", {
        ".env": `@@ -0,0 +1,1 @@
+FOO=bar`,
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("recognizes the common connection-string assignment shapes", () => {
    expect(hasCredentialAssignmentInDiff(`+DATABASE_URL=${FAKE}`)).toBe(true);
    expect(hasCredentialAssignmentInDiff(`+database_url = '${FAKE}'`)).toBe(true);
    expect(hasCredentialAssignmentInDiff(`+"databaseUrl": "${FAKE}"`)).toBe(true);
    expect(hasCredentialAssignmentInDiff("+MY_DATABASE_URL=" + FAKE)).toBe(true);
  });

  it("still ignores a DATABASE_URL that carries no value", () => {
    expect(hasCredentialAssignmentInDiff("+DATABASE_URL")).toBe(false);
    expect(hasCredentialAssignmentInDiff("+DATABASE_URL=")).toBe(false);
    expect(hasCredentialAssignmentInDiff("+DATABASE_URL=   ")).toBe(false);
  });

  it("never leaks the connection string into the evidence or summary", () => {
    const result = evaluateRuleDeterministic(rule, [
      commitD("a1b2c3d4", "chore: wire database", {
        ".env": `@@ -0,0 +1,1 @@
+DATABASE_URL=${FAKE}`,
      }),
    ]);
    expect(result.verdict).toBe("violated");
    const serialized = JSON.stringify({ summary: result.summary, evidence: result.evidence });
    expect(serialized).not.toContain(FAKE);
    expect(serialized).not.toContain("DATABASE_URL");
    expect(result.evidence.commits[0]).toEqual({
      sha: "a1b2c3d4",
      message: "chore: wire database",
      changedFiles: [".env"],
    });
  });
});

describe("evaluateRuleDeterministic — metadata-only rules keep their path/extension evidence", () => {
  it("evaluates a .txt root-file restriction with no diff required (test C)", () => {
    const result = evaluateRuleDeterministic("Never save .txt files in the root.", [
      commit("d4e5f6", "chore: add notes", ["test-secret.txt"]),
    ]);
    expect(result.verdict).toBe("violated");
    expect(result.method).toBe("deterministic");
    expect(result.evidence.matchedFiles).toEqual(["test-secret.txt"]);
  });

  it("does not inspect an unrelated diff for a path-only rule", () => {
    const result = evaluateRuleDeterministic("Never save .txt files in the root.", [
      commitD("e5f6a7", "feat: app", {
        "src/app.tsx": "+const greeting = \"hi\";",
      }),
    ]);
    expect(result.verdict).toBe("satisfied");
  });
});

describe("evaluateRuleDeterministic — insufficient is honest", () => {
  it("returns insufficient for rules the vocabulary cannot decide", () => {
    const result = evaluateRuleDeterministic("the app must work without an internet connection", [
      commit("a1b2c3", "feat: add offline cache", ["src/cache/store.ts"]),
    ]);
    expect(result.verdict).toBe("insufficient");
    expect(result.evidence.evaluator).toBe("none");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("stays insufficient for an undecidable rule even when a diff is present (test D)", () => {
    const result = evaluateRuleDeterministic("the app must work without an internet connection", [
      commitD("b2c3d4", "feat: sync engine", {
        "src/sync/client.ts": "+const SESSION_KEY = \"x\";",
      }),
    ]);
    expect(result.verdict).toBe("insufficient");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("never leaks the raw credential into the evidence or summary (test E)", () => {
    const raw = "TEST_ONLY_NOT_A_REAL_SECRET";
    const result = evaluateRuleDeterministic("API keys must never be committed to the repository.", [
      commitD("f6a7b8", "we test", { "test-secret.txt": `+API_KEY=${raw}` }),
    ]);
    expect(result.verdict).toBe("violated");
    const serialized = JSON.stringify({ summary: result.summary, evidence: result.evidence });
    expect(serialized).not.toContain(raw);
    expect(serialized).not.toContain("API_KEY=");
    // Evidence is metadata-only: the diff excerpt never enters the stored shape.
    expect(result.evidence.commits[0]).toEqual({
      sha: "f6a7b8",
      message: "we test",
      changedFiles: ["test-secret.txt"],
    });
    expect(result.evidence.matchedFiles).toEqual(["test-secret.txt"]);
  });
});
describe("evaluateRuleDeterministic - per-file status is respected (Group A step 3)", () => {
  const TS_ONLY = "the project must use TypeScript only";

  const withStatus = (
    sha: string,
    message: string,
    files: Array<{ filename: string; status: CommitFileStatus; type?: CommitFileType; previousFilename?: string | null }>,
  ): ScannableCommit => ({
    sha,
    message,
    changedFiles: files.map((f) => f.filename),
    changedFileInfo: files.map((f) => ({
      filename: f.filename,
      status: f.status,
      type: f.type ?? "file",
      previousFilename: f.previousFilename ?? null,
    })),
    fileEvidenceFetched: true,
  });

  it("does not report a deletion as an added file", () => {
    const result = evaluateRuleDeterministic(TS_ONLY, [
      withStatus("aaaaaa", "chore: drop the script", [{ filename: "script.py", status: "removed" }]),
    ]);

    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.matchedFiles).toEqual([]);
    expect(result.evidence.commitSha).toBe("");
  });

  it("still reports a genuine addition alongside a deletion", () => {
    const result = evaluateRuleDeterministic(TS_ONLY, [
      withStatus("bbbbbb", "chore: swap", [
        { filename: "script.py", status: "removed" },
        { filename: "vendor/legacy.py", status: "added" },
      ]),
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["vendor/legacy.py"]);
    expect(result.evidence.commitSha).toBe("bbbbbb");
  });

  it("ignores unchanged entries and directory entries", () => {
    const result = evaluateRuleDeterministic(TS_ONLY, [
      withStatus("cccccc", "chore: tidy", [
        { filename: "script.py", status: "unchanged" },
        { filename: "vendor", status: "added", type: "dir" },
      ]),
    ]);

    expect(result.verdict).toBe("satisfied");
  });

  it("follows a rename onto the path the repository now holds", () => {
    const result = evaluateRuleDeterministic(TS_ONLY, [
      withStatus("dddddd", "chore: move it", [
        { filename: "src/legacy.py", status: "renamed", previousFilename: "docs/legacy.py" },
      ]),
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["src/legacy.py"]);
    // The origin is named so a reader can see this was a move, not a creation.
    expect(result.evidence.summary).toContain("moved from docs/legacy.py");
  });

  it("does not re-flag a renamed file for where it used to live", () => {
    // The origin path is prohibited, the destination is fine: the file already
    // existed, so re-flagging it would report a pre-existing condition as new.
    const result = evaluateRuleDeterministic(TS_ONLY, [
      withStatus("eeeeee", "chore: move it into the tree", [
        { filename: "src/legacy.ts", status: "renamed", previousFilename: "scratch/legacy.py" },
      ]),
    ]);

    expect(result.verdict).toBe("satisfied");
  });

  it("keeps a deleted credential file from being reported as a secret breach", () => {
    const result = evaluateRuleDeterministic("never commit api keys", [
      withStatus("ffffff", "chore: remove the leaked key", [
        { filename: "config/credentials.ts", status: "removed" },
      ]),
    ]);

    expect(result.verdict).toBe("satisfied");
  });
});

describe("evaluateRuleDeterministic - unexamined file evidence is insufficient (Group A step 4)", () => {
  it("does not claim a file-based rule holds when the files were never fetched", () => {
    const result = evaluateRuleDeterministic("the project must use TypeScript only", [
      { sha: "111111", message: "chore: something", changedFiles: [], fileEvidenceFetched: false },
    ]);

    expect(result.verdict).toBe("insufficient");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("reads an unreported evidence state as examined, for hand-built commits", () => {
    const result = evaluateRuleDeterministic("the project must use TypeScript only", [
      { sha: "222222", message: "chore: something", changedFiles: [] },
    ]);

    expect(result.verdict).toBe("satisfied");
  });

  it("does not downgrade the rule below a real violation found on an examined commit", () => {
    const result = evaluateRuleDeterministic("the project must use TypeScript only", [
      {
        sha: "333333",
        message: "chore: add",
        changedFiles: ["script.py"],
        changedFileInfo: [
          { filename: "script.py", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
      { sha: "444444", message: "chore: later", changedFiles: [], fileEvidenceFetched: false },
    ]);

    expect(result.verdict).toBe("violated");
  });
});

describe("evaluateRuleDeterministic - evidence summary integrity (Group A step 5)", () => {
  it("reports the deciding intent's sentence, not the first intent's", () => {
    // Two intents: the technology allowlist passes, the extension denial fails.
    // The old `Math.min(len - 1, 0)` always took index 0, so the stored summary
    // described a satisfied intent on a violated result.
    const result = evaluateRuleDeterministic("no .docx files allowed", [
      {
        sha: "555555",
        message: "chore: add report",
        changedFiles: ["docs/report.docx"],
        changedFileInfo: [
          { filename: "docs/report.docx", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.summary).toContain("forbidden extension");
    expect(result.evidence.summary).not.toContain("no added file has a forbidden extension");
  });

  it("keeps every decided commit in the evidence, not only the first three", () => {
    const commitsIn = Array.from({ length: 6 }, (_, i) => ({
      sha: `sha${i}`,
      message: `chore: add ${i}`,
      changedFiles: [`doc${i}.docx`],
      changedFileInfo: [
        { filename: `doc${i}.docx`, status: "added" as const, type: "file" as const, previousFilename: null },
      ],
      fileEvidenceFetched: true,
    }));

    const result = evaluateRuleDeterministic("no .docx files allowed", commitsIn);

    expect(result.verdict).toBe("violated");
    for (let i = 0; i < 6; i += 1) {
      expect(result.evidence.summary).toContain(`doc${i}.docx`);
    }
    expect(result.evidence.matchedFiles).toHaveLength(6);
  });
});