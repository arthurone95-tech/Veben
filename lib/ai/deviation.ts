/**
 * Basic semantic similarity engine (Phase 1).
 *
 * Purpose: compare Blueprint intent text against commit messages to produce a
 * deterministic "Deviation Score". This is the documented Phase 1 approach —
 * a lightweight semantic comparison. The embeddings-based pipeline arrives in
 * Phase 2 (docs/12 Phase 1 deliverable; docs/02 Module A).
 *
 * Similarity is symmetric, bounded [0,1], and deterministic.
 */

const STOPWORDS = new Set(
  "a an and are as at be but by for from has have he her his in is it its of on or that the their they this to was we were will with you your i we our".split(
    " ",
  ),
);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/** Character n-grams (cosine-friendly) to capture word morphology overlap. */
function charGrams(tokensA: string[], tokensB: string[], n = 3): number {
  const grams = (toks: string[]) => {
    const counts = new Map<string, number>();
    for (const tok of toks) {
      for (let i = 0; i + n <= tok.length; i++) {
        const g = tok.slice(i, i + n);
        counts.set(g, (counts.get(g) ?? 0) + 1);
      }
    }
    return counts;
  };
  const a = grams(tokensA);
  const b = grams(tokensB);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  let inter = 0;
  let union = 0;
  const all = new Map(a);
  for (const [g] of b) if (!all.has(g)) all.set(g, 0);
  for (const [g, countA] of a) {
    const countB = b.get(g) ?? 0;
    dot += countA * countB;
    normA += countA * countA;
    inter += Math.min(countA, countB);
  }
  for (const [, count] of b) normB += count * count;
  for (const [g] of all) {
    const countA = a.get(g) ?? 0;
    const countB = b.get(g) ?? 0;
    union += Math.max(countA, countB);
  }
  if (normA === 0 || normB === 0) return 0;
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  // True multiset Jaccard (Σmin/Σmax) so repeated trigrams stay bounded in [0,1].
  const jacGrams = union === 0 ? 0 : inter / union;
  // Clamp each component before blending so no negative or >1 artifact survives.
  const c = Math.min(1, Math.max(0, cosine));
  const j = Math.min(1, Math.max(0, jacGrams));
  return 0.6 * c + 0.4 * j;
}

/** Jaccard overlap of word sets. Bounded [0,1]. */
function wordOverlap(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setB = new Set(tokensB);
  const union = new Set(tokensA);
  for (const w of tokensB) union.add(w);
  let inter = 0;
  for (const w of new Set(tokensA)) if (setB.has(w)) inter++;
  return inter / (union.size || 1);
}

export interface SimilarityResult {
  similarity: number;
  /** 1 - similarity, bounded [0,1]. This is the deviation contribution. */
  deviation: number;
}

/**
 * Semantic similarity between two texts, [0,1]. Returns null when either
 * input has no content to compare.
 */
export function semanticSimilarity(a: string, b: string): SimilarityResult | null {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length === 0 || tb.length === 0) return null;
  const overlap = 0.55 * wordOverlap(ta, tb) + 0.45 * charGrams(ta, tb);
  const similarity = Math.min(1, Math.max(0, overlap));
  return { similarity, deviation: 1 - similarity };
}

/**
 * Deviation score (0..1 fraction) of a Blueprint against a set of commit
 * messages. Equal to 1 - average semantic similarity. Returns null when the
 * blueprint or the message set is empty.
 */
export function deviationScore(blueprint: string, commitMessages: string[]): number | null {
  const comparison = blueprint.trim();
  if (!comparison) return null;
  const messages = commitMessages.map((m) => m.trim()).filter(Boolean);
  if (messages.length === 0) return null;
  const total = messages.reduce(
    (sum, message) => sum + (semanticSimilarity(comparison, message)?.deviation ?? 1),
    0,
  );
  return Math.min(1, Math.max(0, total / messages.length));
}

// ---------------------------------------------------------------------------
// Embeddings-based deviation (Phase 3, M5, docs/16 §4).
//
// This module stays client-safe (pure math and config resolution only): it is
// imported by the client-side drift dashboard for the lexical alignment dots.
// The OpenAI call, the pgvector cache, and the orchestration with the lexical
// fallback live in `lib/engine/deviation-v2.ts` (server-only), see
// `computeDeviation`.
// ---------------------------------------------------------------------------

export const NVIDIA_EMBEDDING_BASE_URL_DEFAULT = "https://integrate.api.nvidia.com/v1";
export const NVIDIA_EMBEDDING_MODEL_DEFAULT = "nvidia/nemotron-3-embed-1b";
export const EMBEDDING_DIM_DEFAULT = 2048;

export interface EmbeddingsEnvConfig {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Input mode for the NVIDIA embeddings API: "passage" for both texts. */
  inputType: "passage" | "query";
  dim: number;
}

/**
 * Resolves the embeddings configuration from environment variables (injectable
 * for tests). The provider, endpoint, and model are isolated behind dedicated
 * variables so they can be swapped independently of the revision model:
 *
 *   NVIDIA_EMBEDDING_PROVIDER   - provider label (default "nvidia")
 *   NVIDIA_EMBEDDING_API_KEY    - required (same key as revisions initially)
 *   NVIDIA_EMBEDDING_BASE_URL   - endpoint base URL (default NVIDIA API)
 *   NVIDIA_EMBEDDING_MODEL      - model id (default nvidia/nemotron-3-embed-1b)
 *
 * Enabled only when the MVP feature flag AND an API key are present, so the
 * engine silently falls back to lexical scoring in every other case. Never
 * exposed to the client bundle (no NEXT_PUBLIC_*).
 */
export function resolveEmbeddingsConfig(
  env: Record<string, string | undefined> = process.env,
): EmbeddingsEnvConfig {
  const apiKey = (env.NVIDIA_EMBEDDING_API_KEY ?? "").trim();
  return {
    enabled: env.DEVIATION_EMBEDDINGS_ENABLED === "true" && apiKey.length > 0,
    apiKey,
    baseUrl: (env.NVIDIA_EMBEDDING_BASE_URL ?? NVIDIA_EMBEDDING_BASE_URL_DEFAULT).replace(/\/+$/, ""),
    model: env.NVIDIA_EMBEDDING_MODEL ?? NVIDIA_EMBEDDING_MODEL_DEFAULT,
    inputType: "passage",
    dim: EMBEDDING_DIM_DEFAULT,
  };
}

export type DeviationMethod = "lexical" | "embeddings";

export interface DeviationResult {
  score: number | null;
  method: DeviationMethod;
}

/** Cosine similarity of two equal-length vectors, [0,1]-clamped for text. */
export function cosineSimilarity(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length === 0) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return null;
  const value = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.min(1, Math.max(0, value));
}

/**
 * Deviation (0..1) from a blueprint vector and commit-message vectors.
 * Equal to 1 minus the mean clamped cosine similarity; bounded [0,1] exactly
 * like the lexical `deviationScore` so the same band thresholds apply in both
 * modes (docs/16 §4: "Band thresholds are unchanged in both modes").
 */
export function deviationFromVectors(
  blueprintVector: number[],
  messageVectors: number[][],
): number | null {
  if (blueprintVector.length === 0 || messageVectors.length === 0) return null;
  let total = 0;
  for (const messageVector of messageVectors) {
    const similarity = cosineSimilarity(blueprintVector, messageVector);
    if (similarity === null) return null;
    total += similarity;
  }
  return Math.min(1, Math.max(0, 1 - total / messageVectors.length));
}