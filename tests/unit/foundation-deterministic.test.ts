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

describe("evaluateRuleDeterministic - satisfied evidence claims nothing (Group A.1)", () => {
  it("does not attach the whole commit window to a satisfied verdict", () => {
    const commitsIn = Array.from({ length: 6 }, (_, i) => ({
      sha: `clean${i}`,
      message: `chore: tidy ${i}`,
      changedFiles: [`src/app${i}.ts`],
      fileEvidenceFetched: true,
    }));

    const result = evaluateRuleDeterministic("no .docx files allowed", commitsIn);

    expect(result.verdict).toBe("satisfied");
    // The removed fallback wrote all six commits here, so a clean scan looked
    // like a detected one to anything reading `evidence.commits`.
    expect(result.evidence.commits).toEqual([]);
    expect(result.evidence.matchedFiles).toEqual([]);
    expect(result.evidence.commitSha).toBe("");
  });

  it("still keeps the per-commit sentences and the unexamined-commit list", () => {
    const result = evaluateRuleDeterministic("no .docx files allowed", [
      { sha: "clean1", message: "chore: tidy", changedFiles: ["src/app.ts"], fileEvidenceFetched: true },
      { sha: "blind", message: "chore: mystery", changedFiles: [], fileEvidenceFetched: false },
    ]);

    expect(result.verdict).toBe("insufficient");
    // The window's real weakness is reported by the gap list, not by silently
    // padding the evidence with commits that motivated nothing.
    expect(result.evidence.commits.map((c) => c.sha)).toEqual(["blind"]);
    expect(result.evidence.unexaminedCommits).toEqual(["blind"]);
    expect(result.summary).toMatch(/not examined at file level/);
  });

  it("still hands the whole window to the model for a rule no evaluator covers", () => {
    // With no deterministic intent nothing can narrow the sample, so the model
    // needs the full metadata context. This is the one legitimate full-window
    // evidence and must not be "fixed" alongside the removed fallback.
    const commitsIn = Array.from({ length: 4 }, (_, i) => ({
      sha: `c${i}`,
      message: `feat: ${i}`,
      changedFiles: [`src/x${i}.ts`],
    }));

    const result = evaluateRuleDeterministic("the app must feel delightful to use", commitsIn);

    expect(result.verdict).toBe("insufficient");
    expect(result.evidence.evaluator).toBe("none");
    expect(result.evidence.commits.map((c) => c.sha)).toEqual(["c0", "c1", "c2", "c3"]);
  });
});
/**
 * The `document` / `documented` substring defect (docs/14 entry 80.5).
 *
 * The binary vocabulary was matched with `includes`, so "document" matched
 * inside "documented" and a rule about documentation *quality* parsed as a
 * decidable ban on document files. The path predicate then did its job
 * correctly and reported a real compliance violation for a `.doc` or `.pdf`
 * file merely existing, which the user never asked about.
 */
describe("the binary vocabulary matches whole words, not substrings", () => {
  it.each([
    "The project must be well documented.",
    "All new modules must be documented.",
    "Documentation must be kept up to date.",
    "The project must include documentation for every public API.",
    "Every public function must have documentation comments.",
    "Documented examples are required for each endpoint.",
    "The repository must be well documented and commented.",
  ])("%s is not a binary_denylist", (rule) => {
    const kinds = parseRuleIntents(rule).map((i) => i.kind);
    expect(kinds).not.toContain("binary_denylist");
  });

  it("leaves a genuine binary denial readable", () => {
    // The control. Without it, a vocabulary that matched nothing at all would
    // pass every case above.
    for (const rule of [
      "No binary files in the repository.",
      "Do not commit any documents.",
      "No images may be added.",
      "No archives allowed.",
      "The repository must contain no executables.",
    ]) {
      expect(parseRuleIntents(rule).map((i) => i.kind)).toContain("binary_denylist");
    }
  });

  it("does not report a violation for a documentation rule on a document file", () => {
    // The confirmed false violation, end to end: a commit adding a Word file
    // under a rule that says nothing about files.
    const result = evaluateRuleDeterministic("The project must be well documented.", [
      {
        sha: "aaaaaaa",
        message: "docs: add the spec",
        changedFiles: ["assets/spec.doc"],
        changedFileInfo: [
          { filename: "assets/spec.doc", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
    ]);

    // The rule reaches no deterministic evaluator, so it is reported as
    // undecided rather than as a compliance failure.
    expect(result.verdict).not.toBe("violated");
    expect(result.evidence.matchedFiles).toEqual([]);
  });

  it("still flags the same file for a rule that really is about documents", () => {
    // The same tree, the same file, a rule that really does deny documents.
    const result = evaluateRuleDeterministic("Do not commit any documents.", [
      {
        sha: "bbbbbbb",
        message: "docs: add the spec",
        changedFiles: ["assets/spec.doc"],
        changedFileInfo: [
          { filename: "assets/spec.doc", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.matchedFiles).toEqual(["assets/spec.doc"]);
  });

  it("matches the credential vocabulary on whole words, inflections included", () => {
    // One matcher for every vocabulary, so a rule cannot be classified by one
    // vocabulary on whole words and by another on substrings.
    //
    // The inflections are the part that has to keep working. The old credential
    // matcher used `includes`, which covered a plural for free - and covered
    // `tokenizer` for free too. Inflection is now folded explicitly through
    // `singularToken`, so a plural still resolves to `secret_denylist` without
    // substring matching coming back to carry it.
    for (const rule of [
      "Passwords must never be committed.",
      "The app must not leak tokens.",
      "Credentials are managed in the vault.",
      "No apikeys in source control.",
      "Secrets must be kept out of source control.",
      "No credential material may reach the repository.",
      "The repository must not contain any API keys.",
      "Env files are stored in the vault, not in source control.",
      "The repository must not contain a dotenv file.",
    ]) {
      expect(parseRuleIntents(rule).map((i) => i.kind), rule).toContain("secret_denylist");
    }
  });

  it("does not read a credential rule out of an unrelated longer word", () => {
    // The counterexample that made `includes` untenable. Each of these is about
    // something else entirely, and each contains a credential term as a substring.
    //
    // `secret_denylist` is a *decidable* family, so a false positive here is not
    // inert: it opens a credential scan the rule never asked for, and its rows are
    // about files the rule never mentioned.
    for (const rule of [
      // "token" inside "tokenizer".
      "A tokenizer must be used for text processing.",
      // "password" inside "passwordless".
      "Passwordless login is required.",
      // "secret" inside "secretary".
      "The secretary owns the meeting notes.",
      // "credentials" inside "credentialing".
      "The service handles credentialing requests.",
      // "key" inside "keyboard".
      "No keyboard input is accepted in the dialog.",
      // "auth" inside "author".
      "Every author must be credited in the changelog.",
    ]) {
      expect(parseRuleIntents(rule).map((i) => i.kind), rule).not.toContain("secret_denylist");
    }
  });

  it("keeps the credential vocabulary matching a sentence that ends in a full stop", () => {
    // The tokenizer strips trailing dots. Without it "Passwords." is not the token
    // "passwords", and a rule written as ordinary prose - which is how rules are
    // written - stops being a secrets rule.
    expect(parseRuleIntents("Do not commit secrets.").map((i) => i.kind)).toContain("secret_denylist");
    expect(parseRuleIntents("No tokens in this repository.").map((i) => i.kind)).toContain("secret_denylist");
    expect(parseRuleIntents("Passwords must never be committed.").map((i) => i.kind)).toContain("secret_denylist");
  });

  it("still matches a multi-word credential phrase as adjacent whole words", () => {
    // "api key" has to appear as two adjacent tokens. A single-token test could
    // pass with a matcher that never handles multi-word phrases at all.
    expect(parseRuleIntents("The repository must not contain any api keys.").map((i) => i.kind)).toContain(
      "secret_denylist",
    );
    // ...and "api" followed by something else is not the phrase.
    expect(parseRuleIntents("The repository must document its api surface.").map((i) => i.kind)).not.toContain(
      "secret_denylist",
    );
  });
});

/**
 * One rule, one intent.
 *
 * The binary loop pushed one intent per matching vocabulary entry, so a rule
 * naming two kinds produced two `binary_denylist` intents whose verdicts
 * disagreed about what the rule forbade. The aggregate was right; the recorded
 * proof was not.
 */
describe("a rule that names two binary kinds yields one intent", () => {
  it("does not duplicate the intent for 'no binary documents'", () => {
    const intents = parseRuleIntents("No binary documents may be committed to the repository.");
    const binary = intents.filter((i) => i.kind === "binary_denylist");

    expect(binary).toHaveLength(1);
  });

  it("unions the kinds so the intent matches what the rule denies", () => {
    const binary = parseRuleIntents("No binary documents may be committed to the repository.").find(
      (i) => i.kind === "binary_denylist",
    );

    // "binary" already covers every kind, so the union is the whole vocabulary
    // plus nothing new. Recorded as a set comparison because order is not the
    // claim being made.
    expect(new Set(binary?.binaryKinds)).toEqual(
      new Set(["archive", "document", "image", "media", "executable", "other"]),
    );
  });

  it("unions the kinds for a rule naming only two specific kinds", () => {
    const binary = parseRuleIntents("No images or archives in this repository.").find(
      (i) => i.kind === "binary_denylist",
    );

    expect(new Set(binary?.binaryKinds)).toEqual(new Set(["image", "archive"]));
  });

  it("does not duplicate for 'unarchived binary files' either", () => {
    const binary = parseRuleIntents("The repository must not contain unarchived binary files.").filter(
      (i) => i.kind === "binary_denylist",
    );

    expect(binary).toHaveLength(1);
  });

  it("keeps a single-kind rule producing a single intent", () => {
    const binary = parseRuleIntents("No images may be added.").filter((i) => i.kind === "binary_denylist");

    expect(binary).toHaveLength(1);
    expect(binary[0].binaryKinds).toEqual(["image"]);
  });
});

/**
 * The detection anchor (`first_commit_sha`), which the resolution pass's
 * ancestry floor compares against (docs/14 entry 80.3).
 *
 * Nothing wrote this column. Migration 0009 backfilled it for rows that already
 * existed, so every row in the database had an anchor and the column looked
 * permanently healthy, while the code path that creates the *next* row never set
 * it. A null anchor makes the floor refuse forever, which is safe and
 * completely invisible.
 */
describe("the detection anchor is the commit that added the offending path", () => {
  const withStatus = (
    sha: string,
    files: Array<{ filename: string; status: CommitFileStatus }>,
  ): ScannableCommit => ({
    sha,
    message: `chore: ${sha}`,
    changedFiles: files.map((f) => f.filename),
    changedFileInfo: files.map((f) => ({
      filename: f.filename,
      status: f.status,
      type: "file" as const,
      previousFilename: null,
    })),
    fileEvidenceFetched: true,
  });

  it("anchors on the commit that added the file, not the newest one that touched it", () => {
    // Newest-first, the order GitHub's commits endpoint returns and `capture.ts`
    // relies on when it reads `commitRows[0]` as the tip. The introducing commit
    // is the oldest match, which is the *last* match in array order - so the
    // direction of this assumption is pinned here rather than assumed.
    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [
      withStatus("newest", [{ filename: "my-test/dist/Atool.exe", status: "modified" }]),
      withStatus("introduced", [{ filename: "my-test/dist/Atool.exe", status: "added" }]),
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.firstBreachCommitSha).toBe("introduced");
  });

  it("does not anchor on a commit that only modified the file", () => {
    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [
      withStatus("only-modified", [{ filename: "my-test/dist/Atool.exe", status: "modified" }]),
    ]);

    expect(result.verdict).toBe("violated");
    // A modification did not introduce the breach, and anchoring there would
    // place the anchor after the breach - the exact fragility the anchor exists
    // to avoid.
    expect(result.evidence.firstBreachCommitSha).toBeNull();
  });

  it("does not anchor on a rename, which did not create the file", () => {
    const renamed: ScannableCommit = {
      sha: "renamed",
      message: "chore: move",
      changedFiles: ["dist/Atool.exe"],
      changedFileInfo: [
        {
          filename: "dist/Atool.exe",
          status: "renamed",
          type: "file",
          previousFilename: "old/Atool.exe",
        },
      ],
      fileEvidenceFetched: true,
    };

    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [renamed]);

    expect(result.evidence.firstBreachCommitSha).toBeNull();
  });

  it("records no anchor when the window carries no per-file status", () => {
    // Only paths, no statuses: nothing distinguishes "added" from "modified", so
    // the anchor cannot be established. Absence of proof is recorded as absence
    // rather than filled with the trigger commit, which is what put a violation
    // on a branch the project does not ship.
    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [
      commit("unknown-window", "chore: add", ["my-test/dist/Atool.exe"]),
    ]);

    expect(result.verdict).toBe("violated");
    expect(result.evidence.firstBreachCommitSha).toBeNull();
    // The trigger commit is still recorded, and still only for the trigger.
    expect(result.evidence.commitSha).toBe("unknown-window");
  });

  it("records no anchor for a satisfied verdict", () => {
    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [
      withStatus("clean", [{ filename: "src/app.ts", status: "modified" }]),
    ]);

    expect(result.verdict).toBe("satisfied");
    expect(result.evidence.firstBreachCommitSha).toBeNull();
  });

  it("records no anchor for a rule no evaluator covers", () => {
    const result = evaluateRuleDeterministic("the app must feel delightful to use", [
      withStatus("whatever", [{ filename: "src/app.ts", status: "added" }]),
    ]);

    expect(result.evidence.firstBreachCommitSha).toBeNull();
  });

  it("anchors on the oldest adding commit when several added offending files", () => {
    const result = evaluateRuleDeterministic("Do not commit any .exe or .bin files.", [
      withStatus("newer-exe", [{ filename: "dist/B.exe", status: "added" }]),
      withStatus("older-exe", [{ filename: "dist/A.exe", status: "added" }]),
    ]);

    // Both files were introduced, and the anchor is the first breach - the
    // earliest commit that started the cycle, not the most recent addition.
    expect(result.evidence.firstBreachCommitSha).toBe("older-exe");
  });
});
