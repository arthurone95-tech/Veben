import { describe, expect, it } from "vitest";
import { deviationScore, semanticSimilarity } from "@/lib/ai/deviation";
import { deviationBand } from "@/lib/utils/deviation-band";

describe("semanticSimilarity", () => {
  it("returns null for empty inputs", () => {
    expect(semanticSimilarity("", "hello world")).toBeNull();
    expect(semanticSimilarity("hello world", " ")).toBeNull();
    expect(semanticSimilarity("", "")).toBeNull();
  });

  it("is symmetric", () => {
    const a = semanticSimilarity("Add offline sync queue", "offline sync queue added");
    const b = semanticSimilarity("offline sync queue added", "Add offline sync queue");
    expect(a?.similarity).toBeCloseTo(b!.similarity, 10);
  });

  it("exact matches score higher than unrelated text", () => {
    const same = semanticSimilarity("offline sync queue works", "offline sync queue works");
    const different = semanticSimilarity("offline sync queue works", "fix reveal passphrase export");
    expect(same!.similarity).toBeGreaterThan(different!.similarity);
  });
});

describe("deviationScore", () => {
  it("returns null without a blueprint or messages", () => {
    expect(deviationScore("", ["add feature"])).toBeNull();
    expect(deviationScore("my blueprint", [])).toBeNull();
  });

  it("produces a lower score for aligned commits", () => {
    const aligned = deviationScore("EzyDrive must work offline for drivers in Ghana", [
      "add offline sync queue",
      "sync GPS routes when signal available",
    ]);
    const drifted = deviationScore("EzyDrive must work offline for drivers in Ghana", [
      "rename pricing tiers",
      "update marketing copy",
    ]);
    expect(aligned).not.toBeNull();
    expect(drifted).not.toBeNull();
    expect(aligned!).toBeLessThan(drifted!);
  });

  it("is bounded to [0, 1]", () => {
    const score = deviationScore("blueprint text", ["a1", "b2", "c3"]);
    expect(score).not.toBeNull();
    expect(score!).toBeGreaterThanOrEqual(0);
    expect(score!).toBeLessThanOrEqual(1);
  });
});

describe("deviationBand", () => {
  it("classifies lexical thresholds per approved Phase 1 design", () => {
    expect(deviationBand(0.1)).toBe("on-track");
    expect(deviationBand(0.2)).toBe("minor");
    expect(deviationBand(0.49)).toBe("minor");
    expect(deviationBand(0.5)).toBe("major");
    expect(deviationBand(0.99)).toBe("major");
  });

  it("classifies embedding thresholds per approved M5 bands (58/75)", () => {
    const emb = (v: number) => deviationBand(v, "embeddings");
    expect(emb(0)).toBe("on-track");
    expect(emb(0.57)).toBe("on-track");
    expect(emb(0.579)).toBe("on-track");
    expect(emb(0.58)).toBe("minor");
    expect(emb(0.6)).toBe("minor");
    expect(emb(0.749)).toBe("minor");
    expect(emb(0.75)).toBe("major");
    expect(emb(0.8)).toBe("major");
    expect(emb(1)).toBe("major");
  });
});