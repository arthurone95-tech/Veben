import { DEVIATION } from "@/config/constants";

export type DeviationBand = "on-track" | "minor" | "major";

/** Classify a deviation score (0..1 fraction) into the approved display band. */
export function deviationBand(scoreFraction: number): DeviationBand {
  if (scoreFraction >= DEVIATION.MAJOR_THRESHOLD) return "major";
  if (scoreFraction >= DEVIATION.MINOR_THRESHOLD) return "minor";
  return "on-track";
}