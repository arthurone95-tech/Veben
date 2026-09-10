import { DEVIATION } from "@/config/constants";

export type DeviationBand = "on-track" | "minor" | "major";

/**
 * Classify a deviation score (0..1 fraction) into the approved display band.
 *
 * Bands are method-specific: embeddings scoring uses M5's calibrated
 * thresholds (58% minor / 75% major), the lexical fallback keeps the Phase 1
 * thresholds (20% minor / 50% major). This prevents embedding results from
 * being misread against the old lexical bands.
 */
export function deviationBand(scoreFraction: number, method: "lexical" | "embeddings" = "lexical"): DeviationBand {
  const minor = method === "embeddings" ? DEVIATION.EMBEDDINGS_MINOR_THRESHOLD : DEVIATION.MINOR_THRESHOLD;
  const major = method === "embeddings" ? DEVIATION.EMBEDDINGS_MAJOR_THRESHOLD : DEVIATION.MAJOR_THRESHOLD;
  if (scoreFraction >= major) return "major";
  if (scoreFraction >= minor) return "minor";
  return "on-track";
}