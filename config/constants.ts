export const APP_NAME = "veben";

export const APP_NAME_DISPLAY = "Veben";

export const APP_DESCRIPTION =
  "A semantic connective layer for software development. It hosts no code, databases, or models; it weaves the data of existing tools together with human intent as the master thread.";

/** Deviation thresholds as fractions (0..1). Per approved Phase 1 design (docs/13). */
export const DEVIATION = {
  /** Below this the project is "on track" (emerald). */
  MINOR_THRESHOLD: 0.2,
  /** At or above this the project is in "major drift" (rose) and threshold_exceeded is set. */
  MAJOR_THRESHOLD: 0.5,
} as const;