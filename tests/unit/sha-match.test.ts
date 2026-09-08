import { describe, expect, it } from "vitest";
import { findShaMatch, shaMatches } from "@/lib/utils/sha-match";

/** Compact readable SHAs (40 hex chars). */
const FULL_A = "abcdef1234567890abcdef1234567890abcdef12";
const FULL_B = "1122334455667788990011223344556677889900";
const SHORT_A_7 = FULL_A.slice(0, 7);
const SHORT_A_10 = FULL_A.slice(0, 10);

describe("shaMatches", () => {
  it("matches a full SHA against the same full SHA", () => {
    expect(shaMatches(FULL_A, FULL_A)).toBe(true);
  });

  it("matches a full SHA against a valid 7-character short SHA", () => {
    expect(shaMatches(FULL_A, SHORT_A_7)).toBe(true);
    expect(shaMatches(SHORT_A_7, FULL_A)).toBe(true);
  });

  it("matches a full SHA against a longer short SHA", () => {
    expect(shaMatches(FULL_A, SHORT_A_10)).toBe(true);
  });

  it("matches uppercase and lowercase variants case-insensitively", () => {
    expect(shaMatches(FULL_A.toUpperCase(), FULL_A)).toBe(true);
    expect(shaMatches(FULL_A.toUpperCase(), SHORT_A_7)).toBe(true);
    expect(shaMatches(FULL_A, SHORT_A_7.toUpperCase())).toBe(true);
  });

  it("does not match unrelated SHAs", () => {
    expect(shaMatches(FULL_A, FULL_B)).toBe(false);
  });

  it("does not match a short SHA below the safe minimum", () => {
    expect(shaMatches(FULL_A, FULL_A.slice(0, 6))).toBe(false);
  });

  it("does not match when neither side is a full SHA (ambiguous prefix)", () => {
    expect(shaMatches(SHORT_A_7, SHORT_A_10)).toBe(false);
  });

  it("rejects non-hex and empty inputs", () => {
    expect(shaMatches(FULL_A, "not-a-sha!")).toBe(false);
    expect(shaMatches(FULL_A, "")).toBe(false);
    expect(shaMatches(null, FULL_A)).toBe(false);
  });
});

describe("findShaMatch", () => {
  it("returns the unique candidate for an unambiguous short prefix", () => {
    expect(findShaMatch(SHORT_A_7, [FULL_A, FULL_B])).toBe(FULL_A);
  });

  it("returns null when multiple candidates share the same prefix", () => {
    const twin = `${FULL_A.slice(0, 8)}00000000000000000000000000000000`; // same 7-char prefix, different SHA
    expect(findShaMatch(SHORT_A_7, [FULL_A, twin])).toBe(null);
  });

  it("returns null when no candidate matches", () => {
    expect(findShaMatch(FULL_A, [FULL_B])).toBe(null);
  });

  it("returns the exact full candidate for a full target", () => {
    expect(findShaMatch(FULL_A.toUpperCase(), [FULL_A])).toBe(FULL_A);
  });
});

describe("deployment + error-group release matching via shaMatches", () => {
  it("matches a deployment commit ref (short) against a stored commit (full)", () => {
    expect(shaMatches(SHORT_A_7, FULL_A)).toBe(true);
  });

  it("matches a Sentry release (short) against a stored commit (full)", () => {
    expect(shaMatches(SHORT_A_10, FULL_A)).toBe(true);
  });
});