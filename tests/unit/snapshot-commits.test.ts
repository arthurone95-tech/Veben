import { describe, expect, it } from "vitest";
import { commitsFromSnapshotMetadata, type SnapshotCommit } from "@/lib/utils/snapshot-commits";

describe("commitsFromSnapshotMetadata · As-Built commit fallback", () => {
  it("returns an empty list for missing or invalid metadata", () => {
    expect(commitsFromSnapshotMetadata(null)).toEqual([]);
    expect(commitsFromSnapshotMetadata(undefined)).toEqual([]);
    expect(commitsFromSnapshotMetadata({})).toEqual([]);
    expect(commitsFromSnapshotMetadata({ commits: "nope" })).toEqual([]);
    expect(commitsFromSnapshotMetadata("plain string")).toEqual([]);
  });

  it("maps snapshot-style commits with ISO timestamp strings, branch and changed_files", () => {
    const metadata = {
      commits: [
        {
          sha: "abc123",
          message: "Add settings page",
          author: "dev@example.com",
          timestamp: "2026-08-01T10:00:00.000Z",
          branch: "main",
          changed_files: ["src/settings.tsx", "src/app.tsx"],
        },
      ],
      pulls: [],
    };

    const result: SnapshotCommit[] = commitsFromSnapshotMetadata(metadata);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      sha: "abc123",
      message: "Add settings page",
      author: "dev@example.com",
      at: "2026-08-01T10:00:00.000Z",
      branch: "main",
      changedFiles: ["src/settings.tsx", "src/app.tsx"],
    });
  });

  it("handles Date timestamps and the changedFiles spelling defensively", () => {
    const metadata = {
      commits: [
        {
          sha: "def456",
          message: "Tweak UI",
          author: "qa",
          timestamp: new Date("2026-08-02T12:00:00.000Z"),
          branch: "dev",
          changedFiles: [],
        },
      ],
    };
    const [row] = commitsFromSnapshotMetadata(metadata);
    expect(row.at).toBe("2026-08-02T12:00:00.000Z");
    expect(row.branch).toBe("dev");
    expect(row.changedFiles).toEqual([]);
  });

  it("limits the returned rows and skips malformed entries", () => {
    const metadata = {
      commits: [
        { sha: "a", message: "one", author: "x", timestamp: null },
        { message: "two" },
        { sha: "c", message: "three", author: "z", timestamp: "2026-08-03T00:00:00.000Z" },
      ],
    };
    const result = commitsFromSnapshotMetadata(metadata, 2);
    expect(result).toHaveLength(2);
    expect(result[0].sha).toBe("a");
    expect(result[1].sha).toBe("");
    expect(result[1].changedFiles).toEqual([]);
  });
});