export const APP_NAME = "veben";

export const APP_NAME_DISPLAY = "Veben";

export const APP_DESCRIPTION =
  "A semantic connective layer for software development. It hosts no code, databases, or models; it weaves the data of existing tools together with human intent as the master thread.";

/**
 * Deviation thresholds as fractions (0..1). Lexical thresholds come from the
 * approved Phase 1 design (docs/13). Embedding thresholds are the M5-approved
 * calibration (docs/16 §4 + entry 38): 58% minor, 75% major.
 */
export const DEVIATION = {
  /** Below this the lexical result is "on track" (emerald). */
  MINOR_THRESHOLD: 0.2,
  /** At or above this the lexical result is in "major drift" (rose) and threshold_exceeded is set. */
  MAJOR_THRESHOLD: 0.5,
  /** Embedding-mode minor threshold (approved M5, 58%). */
  EMBEDDINGS_MINOR_THRESHOLD: 0.58,
  /** Embedding-mode major threshold (approved M5, 75%). */
  EMBEDDINGS_MAJOR_THRESHOLD: 0.75,
} as const;