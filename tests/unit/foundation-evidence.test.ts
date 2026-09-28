import { describe, expect, it, vi } from "vitest";
import {
  buildFoundationEvidence,
  FOUNDATION_COMMIT_WINDOW,
  FOUNDATION_DETAIL_COMMIT_LIMIT,
} from "@/lib/engine/foundation-evidence";
import { evaluateRuleDeterministic } from "@/lib/engine/foundation-evaluators";
import type { CommitFileInfo } from "@/lib/connectors/github";
import type { NormalizedCommit } from "@/lib/connectors/schemas";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";

/**
 * Group A steps 2 and 4: one shared evidence build, an explicit per-commit
 * evidence state, and a hard limit on what the scan can claim. Before this,
 * capture and sync each rolled their own 5-of-25 detail fetch and treated the
 * 20 unexamined commits as "changed nothing", which is how a 25-commit window
 * silently reported a rule as satisfied.
 */

function commits(count: number): NormalizedCommit[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `id-${i}`,
    sha: `sha${String(i).padStart(2, "0")}`,
    message: `chore: change ${i}`,
    author: "A",
    timestamp: new Date(2026, 0, i + 1),
    repo: "octocat/Hello-World",
    branch: "main",
    changed_files: [],
    raw_url: `https://github.com/octocat/Hello-World/commit/sha${i}`,
  }));
}

function file(over: Partial<CommitFileInfo> = {}): CommitFileInfo {
  return {
    filename: "src/app.ts",
    status: "modified",
    type: "file",
    previousFilename: null,
    additions: 1,
    deletions: 1,
    patch: "@@ -1 +1 @@",
    ...over,
  };
}

describe("buildFoundationEvidence", () => {
  it("fetches detail for only the newest commits in the window", async () => {
    const fetchDetail = vi.fn(async (sha: string) => [file({ filename: `${sha}.ts` })]);
    const input = commits(FOUNDATION_COMMIT_WINDOW);

    const evidence = await buildFoundationEvidence(input, fetchDetail);

    expect(fetchDetail).toHaveBeenCalledTimes(FOUNDATION_DETAIL_COMMIT_LIMIT);
    expect(evidence.detailFailures).toEqual([]);
    expect(evidence.scannableCommits).toHaveLength(FOUNDATION_COMMIT_WINDOW);
  });

  it("marks examined commits as examined and carries their per-file status", async () => {
    const evidence = await buildFoundationEvidence(commits(2), async () => [
      file({ filename: "src/a.ts", status: "renamed", previousFilename: "src/b.ts" }),
      file({ filename: "docs/gone.md", status: "removed" }),
    ]);

    const [first] = evidence.scannableCommits;
    expect(first.fileEvidenceFetched).toBe(true);
    expect(first.changedFiles).toEqual(["src/a.ts", "docs/gone.md"]);
    expect(first.changedFileInfo).toEqual([
      { filename: "src/a.ts", status: "renamed", type: "file", previousFilename: "src/b.ts" },
      { filename: "docs/gone.md", status: "removed", type: "file", previousFilename: null },
    ]);
    expect(evidence.changedFilesBySha.get("sha00")).toEqual(["src/a.ts", "docs/gone.md"]);
  });

  it("marks commits outside the detail window as unexamined instead of clean", async () => {
    const evidence = await buildFoundationEvidence(commits(FOUNDATION_DETAIL_COMMIT_LIMIT + 3), async () => [
      file(),
    ]);

    const beyond = evidence.scannableCommits[FOUNDATION_DETAIL_COMMIT_LIMIT];
    expect(beyond.fileEvidenceFetched).toBe(false);
    expect(beyond.changedFileInfo).toBeNull();
    expect(evidence.changedFilesBySha.has(beyond.sha)).toBe(false);
  });

  it("reports a detail failure and still scans the commit as unexamined", async () => {
    const evidence = await buildFoundationEvidence(commits(1), async () => {
      throw new Error("rate limit exceeded");
    });

    expect(evidence.detailFailures).toEqual([{ sha: "sha00", message: "rate limit exceeded" }]);
    expect(evidence.scannableCommits[0].fileEvidenceFetched).toBe(false);
  });

  it("keeps a bearer token out of a reported detail failure", async () => {
    const evidence = await buildFoundationEvidence(commits(1), async () => {
      throw new Error("Authorization: Bearer super_secret_token_xyz failed");
    });

    expect(evidence.detailFailures[0].message).toContain("Bearer [REDACTED]");
    expect(evidence.detailFailures[0].message).not.toContain("super_secret_token_xyz");
  });

  it("does not fetch detail at all when there are no commits", async () => {
    const fetchDetail = vi.fn(async () => [file()]);

    const evidence = await buildFoundationEvidence([], fetchDetail);

    expect(fetchDetail).not.toHaveBeenCalled();
    expect(evidence.scannableCommits).toEqual([]);
  });
});

describe("window expiry no longer clears a violation (Scenario H)", () => {
  const TS_ONLY = "the project must use TypeScript only";

  it("answers insufficient - not satisfied - once a breach falls out of the detail window", () => {
    // The breach was detected while the commit was inside the detail window.
    const examined = evaluateRuleDeterministic(TS_ONLY, [
      {
        sha: "sha00",
        message: "chore: add",
        changedFiles: ["script.py"],
        changedFileInfo: [
          { filename: "script.py", status: "added", type: "file", previousFilename: null },
        ],
        fileEvidenceFetched: true,
      },
    ]);
    expect(examined.verdict).toBe("violated");

    // Twenty-five later commits: the breaching commit is gone from the window
    // and the newest five are examined and clean. The rule is not proven
    // satisfied, it is simply not decidable from this window any more.
    const later = Array.from({ length: FOUNDATION_COMMIT_WINDOW }, (_, i) => ({
      sha: `later${i}`,
      message: `chore: touch ${i}`,
      changedFiles: ["src/app.ts"],
      changedFileInfo: [
        { filename: "src/app.ts", status: "modified" as const, type: "file" as const, previousFilename: null },
      ],
      fileEvidenceFetched: i < 5,
    }));

    const after = evaluateRuleDeterministic(TS_ONLY, later);
    expect(after.verdict).toBe("insufficient");
  });

  it("still decides a commit-message rule when no file evidence exists", () => {
    const result = evaluateRuleDeterministic("use conventional commits", [
      { sha: "sha00", message: "no prefix here", changedFiles: [], fileEvidenceFetched: false },
    ]);

    expect(result.verdict).toBe("violated");
  });
});

describe("safeFailureMessage redaction", () => {
  it("redacts the whole token, including underscore-separated segments", () => {
    const out = safeFailureMessage(new Error("call failed: Bearer super_secret_token_xyz-123 done"));
    expect(out).not.toContain("super_secret_token_xyz");
    // A partial redaction that leaves the tail of the token behind still leaks.
    expect(out).not.toContain("_secret_token_xyz");
    expect(out).not.toContain("token_xyz");
    expect(out).toContain("Bearer [REDACTED]");
  });

  it("redacts base64 and slash-bearing tokens", () => {
    const out = safeFailureMessage(new Error("Bearer ghp_9zX/ab+cd=ef"));
    expect(out).toBe("Bearer [REDACTED]");
  });
});