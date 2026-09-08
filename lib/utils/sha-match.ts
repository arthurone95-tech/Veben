/**
 * Safe full/short SHA matching (Phase 2, docs/15 §7 record).
 *
 * A full 40-character Git SHA and a short SHA must match when the short form
 * is a valid minimum-length prefix of the full form. Comparison is
 * case-insensitive and ambiguous prefix matches are never selected.
 */

const HEX = /^[0-9a-fA-F]+$/;

/** Minimum accepted short-SHA length (Git's default abbreviation). */
export const SHORT_SHA_MIN = 7;

/** Full Git object SHA length. */
export const FULL_SHA_LEN = 40;

/** Normalize a SHA: trim, require hex shape, lowercase. Returns null when not a SHA. */
export function normalizeSha(sha: unknown): string | null {
  if (typeof sha !== "string") return null;
  const value = sha.trim();
  if (!value || !HEX.test(value)) return null;
  return value.toLowerCase();
}

/**
 * Compare two SHA representations (full and/or short).
 * Returns true when:
 *  - both normalize to the identical string, or
 *  - the shorter form is >= SHORT_SHA_MIN chars and is a prefix of the longer
 *    form, and the longer form is a full-length SHA.
 * Unrelated SHAs and sub-minimum short forms return false.
 */
export function shaMatches(a: unknown, b: unknown): boolean {
  const left = normalizeSha(a);
  const right = normalizeSha(b);
  if (!left || !right) return false;
  if (left === right) return true;

  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  if (short.length < SHORT_SHA_MIN) return false;
  // Only treat a prefix as a match when the longer side is a full SHA.
  // Two short strings that merely share a prefix are ambiguous, not a match.
  if (long.length !== FULL_SHA_LEN) return false;
  return long.startsWith(short);
}

/**
 * Find the unique candidate that matches `target`.
 * Returns null when nothing matches or when multiple candidates share the
 * matching prefix (ambiguous) — never an arbitrary pick.
 */
export function findShaMatch(target: unknown, candidates: string[]): string | null {
  const normalizedTarget = normalizeSha(target);
  if (!normalizedTarget) return null;
  const matches = candidates.filter((candidate) => shaMatches(normalizedTarget, candidate));
  return matches.length === 1 ? matches[0] : null;
}