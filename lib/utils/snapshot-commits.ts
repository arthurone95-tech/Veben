export interface SnapshotCommit {
  sha: string;
  message: string;
  author: string;
  at: string;
  branch: string;
  changedFiles: string[];
}

/**
 * Extract normalized commits embedded in a snapshot's JSON metadata.
 * Older Drift syncs stored commits only inside snapshot metadata (never in
 * the normalized commits table), so As-Built reads fall back to this source
 * instead of showing a misleading empty state.
 */
export function commitsFromSnapshotMetadata(metadata: unknown, limit = 10): SnapshotCommit[] {
  if (!metadata || typeof metadata !== "object" || !("commits" in metadata)) return [];
  const list = (metadata as { commits?: unknown }).commits;
  if (!Array.isArray(list)) return [];
  return list.slice(0, limit).map((c) => c as Record<string, unknown>).map((c) => ({
    sha: typeof c.sha === "string" ? c.sha : "",
    message: typeof c.message === "string" ? c.message : "",
    author: typeof c.author === "string" ? c.author : "unknown",
    at: c.timestamp instanceof Date ? c.timestamp.toISOString() : c.timestamp != null ? String(c.timestamp) : "",
    branch: typeof c.branch === "string" ? c.branch : "",
    changedFiles: Array.isArray(c.changed_files)
      ? (c.changed_files as unknown[]).map(String)
      : Array.isArray(c.changedFiles)
        ? (c.changedFiles as unknown[]).map(String)
        : [],
  }));
}