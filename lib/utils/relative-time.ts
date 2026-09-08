/** Compact relative time for snapshot timestamps (docs/15 §3.2 SnapshotRow). */
export function relativeTime(date: string | Date | null | undefined): string {
  if (!date) return "";
  const parsed = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(parsed.getTime())) return "";
  const seconds = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 86400 * 7) return `${Math.floor(seconds / 86400)}d ago`;
  return parsed.toLocaleDateString(undefined, { weekday: "short" });
}