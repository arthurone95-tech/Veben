import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGitHubCommitDetail, CommitFileInfoSchema, type CommitFileInfo } from "@/lib/connectors/github";

/**
 * Group A step 1: the commit-detail boundary must carry the per-file status,
 * type, and rename origin, and must validate the response instead of
 * degrading an unreadable shape into an empty file list. An empty list is
 * indistinguishable from "this commit touched nothing", which is the false
 * clean signal that let Foundation scans report compliance they never checked.
 */

const REPO = { owner: "octocat", repo: "Hello-World" };

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

describe("fetchGitHubCommitDetail", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("carries status, type, and previous_filename through to the caller", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        files: [
          {
            filename: "src/app.ts",
            status: "added",
            type: "file",
            additions: 10,
            deletions: 0,
            patch: "@@ -0,0 +1,10 @@",
          },
          {
            filename: "src/legacy.py",
            previous_filename: "old/legacy.py",
            status: "renamed",
            type: "file",
            additions: 0,
            deletions: 0,
            patch: "similarity index 100%",
          },
          { filename: "docs/old.md", status: "removed", type: "file", additions: 0, deletions: 40 },
        ],
      }),
    );

    const files = await fetchGitHubCommitDetail("token", REPO, "abc123");

    expect(files).toHaveLength(3);
    expect(files[0]).toMatchObject({ status: "added", type: "file", previousFilename: null });
    expect(files[1]).toMatchObject({
      filename: "src/legacy.py",
      status: "renamed",
      previousFilename: "old/legacy.py",
    });
    expect(files[2]).toMatchObject({ filename: "docs/old.md", status: "removed" });
  });

  it("never defaults a missing status to something that looks like an addition", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ files: [{ filename: "a.ts", additions: 1, deletions: 0 }] }),
    );

    const [file] = await fetchGitHubCommitDetail("token", REPO, "abc123");

    expect(file.status).toBe("changed");
    expect(file.type).toBe("file");
    expect(file.previousFilename).toBeNull();
  });

  it("degrades an unrecognized status instead of failing the whole scan", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ files: [{ filename: "a.ts", status: "brand_new_status", type: "weird" }] }),
    );

    const [file] = await fetchGitHubCommitDetail("token", REPO, "abc123");

    expect(file.status).toBe("changed");
    expect(file.type).toBe("file");
  });

  it("tolerates a missing patch (binary blobs) by reporting no diff", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ files: [{ filename: "logo.png", status: "added", type: "file" }] }),
    );

    const [file] = await fetchGitHubCommitDetail("token", REPO, "abc123");

    expect(file.patch).toBeNull();
  });

  it("throws rather than returning an empty list for an unreadable response", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ unexpected: "shape" }));

    await expect(fetchGitHubCommitDetail("token", REPO, "abc123")).rejects.toThrow(
      /commit-detail response Veben could not read/,
    );
  });

  it("returns an empty list only when the commit genuinely has an empty file list", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ sha: "abc123", files: [] }));

    expect(await fetchGitHubCommitDetail("token", REPO, "abc123")).toEqual([]);
  });

  it("treats a missing files array as unreadable, not as an empty commit", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ sha: "abc123" }));

    await expect(fetchGitHubCommitDetail("token", REPO, "abc123")).rejects.toThrow(
      /commit-detail response Veben could not read/,
    );
  });

  it("drops an entry with no usable filename instead of failing the whole commit", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        files: [{ status: "added" }, { filename: "a.ts", status: "added", type: "file" }],
      }),
    );

    const files = await fetchGitHubCommitDetail("token", REPO, "abc123");

    expect(files).toHaveLength(1);
    expect(files[0].filename).toBe("a.ts");
  });
});

describe("CommitFileInfoSchema", () => {
  it("requires a filename and supplies safe defaults for everything else", () => {
    expect(CommitFileInfoSchema.safeParse({ status: "added" }).success).toBe(false);

    const parsed = CommitFileInfoSchema.parse({ filename: "a.ts" });
    expect(parsed).toMatchObject({ status: "changed", type: "file", additions: 0, deletions: 0 });
  });

  it("keeps the widened CommitFileInfo shape assignable from the schema output", () => {
    const info: CommitFileInfo = {
      filename: "a.ts",
      status: "added",
      type: "file",
      previousFilename: null,
      additions: 0,
      deletions: 0,
      patch: null,
    };
    expect(info.status).toBe("added");
  });
});
