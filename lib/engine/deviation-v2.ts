/**
 * Embeddings-based Deviation engine (Phase 3, M5, docs/16 §4 & decision 7).
 *
 * This module is server-only. It owns the NVIDIA embeddings API call
 * (`nvidia/nemotron-3-embed-1b` by default, native 2048-dim output), the
 * `deviation_embeddings` pgvector cache (bounds cost: a text is embedded at
 * most once per model), and the orchestration that silently falls back to the
 * Phase 1 lexical algorithm whenever embeddings are disabled, misconfigured,
 * or fail at runtime.
 *
 * The pure math and config resolution shared with the client bundle live in
 * `lib/ai/deviation.ts`; `computeDeviation` is the single entry point used by
 * the sync and capture flows.
 */

import { createHash } from "crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { deviationEmbeddings } from "@/lib/db/schema";
import {
  deviationFromVectors,
  deviationScore,
  resolveEmbeddingsConfig,
  type DeviationMethod,
  type DeviationResult,
} from "@/lib/ai/deviation";

const EMBEDDING_BATCH_SIZE = 100;

/** Marker for every "embeddings could not be used" condition. */
export class EmbeddingUnavailableError extends Error {
  constructor(reason: string = "embeddings_unavailable", options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "EmbeddingUnavailableError";
  }
}

export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Whether embeddings scoring is configured and available right now. Drives the
 * Drift card's "basic lexical fallback" caption: true → silent embeddings mode,
 * false → the caption is shown (docs/16 §4).
 */
export function embeddingComparisonAvailable(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return resolveEmbeddingsConfig(env).enabled;
}

async function readCached(model: string, hashes: string[]): Promise<Map<string, number[]>> {
  if (hashes.length === 0) return new Map();
  const rows = await db
    .select({
      contentHash: deviationEmbeddings.contentHash,
      vector: deviationEmbeddings.vector,
    })
    .from(deviationEmbeddings)
    .where(and(eq(deviationEmbeddings.model, model), inArray(deviationEmbeddings.contentHash, hashes)));
  const map = new Map<string, number[]>();
  for (const row of rows) map.set(row.contentHash, row.vector);
  return map;
}

async function writeCache(
  model: string,
  dim: number,
  entries: { hash: string; vector: number[] }[],
): Promise<void> {
  if (entries.length === 0) return;
  await db
    .insert(deviationEmbeddings)
    .values(entries.map((e) => ({ model, dim, contentHash: e.hash, vector: e.vector })))
    .onConflictDoNothing();
}

interface EmbedRequestContext {
  apiKey: string;
  baseUrl: string;
  model: string;
  inputType: "passage" | "query";
  fetchImpl?: typeof fetch;
}

/** Calls the NVIDIA OpenAI-compatible `/embeddings` endpoint for a batch. */
async function requestEmbeddings(ctx: EmbedRequestContext, texts: string[]): Promise<number[][]> {
  const fetchImpl = ctx.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${ctx.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ctx.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: ctx.model, input: texts, input_type: ctx.inputType }),
    });
  } catch (cause) {
    throw new EmbeddingUnavailableError("nvidia_unreachable", { cause });
  }
  if (!res.ok) {
    throw new EmbeddingUnavailableError(`nvidia_http_${res.status}`);
  }
  const data = (await res.json().catch(() => null)) as { data?: { embedding?: unknown }[] } | null;
  const embeddings = data?.data?.map((row) => row.embedding).filter((e): e is unknown[] => Array.isArray(e));
  if (!embeddings || embeddings.length !== texts.length) {
    throw new EmbeddingUnavailableError("nvidia_malformed");
  }
  return embeddings as number[][];
}

/**
 * Resolves embeddings for the given texts, serving hits from the pgvector
 * cache and embedding only the missing texts (batched, bounded by the cache).
 * Returns vectors in the same order as `texts`.
 */
export async function getEmbeddingVectors(
  apiKey: string,
  baseUrl: string,
  model: string,
  dim: number,
  texts: string[],
  inputType: "passage" | "query" = "passage",
  fetchImpl?: typeof fetch,
): Promise<number[][]> {
  const unique = [...new Set(texts)];
  const hashes = unique.map((hashable) => contentHash(hashable));
  const cached = await readCached(model, hashes);
  const missing: { text: string; hash: string }[] = [];
  unique.forEach((text, i) => {
    if (!cached.has(hashes[i])) missing.push({ text, hash: hashes[i] });
  });

  const resolved = new Map<string, number[]>(cached);
  for (let i = 0; i < missing.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = missing.slice(i, i + EMBEDDING_BATCH_SIZE);
    const embeddings = await requestEmbeddings(
      { apiKey, baseUrl, model, inputType, fetchImpl },
      batch.map((m) => m.text),
    );
    const toWrite: { hash: string; vector: number[] }[] = [];
    batch.forEach((item, j) => {
      resolved.set(item.hash, embeddings[j]);
      toWrite.push({ hash: item.hash, vector: embeddings[j] });
    });
    await writeCache(model, dim, toWrite);
  }

  return texts.map((text) => resolved.get(contentHash(text))!);
}

export interface ComputeDeviationOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/**
 * Deviation of a Blueprint against commit messages, using embeddings scoring
 * when configured and available and the lexical algorithm otherwise. The
 * result always carries the method so callers/analytics know which measure ran.
 */
export async function computeDeviation(
  blueprint: string,
  commitMessages: string[],
  opts: ComputeDeviationOptions = {},
): Promise<DeviationResult> {
  const cfg = resolveEmbeddingsConfig(opts.env);
  const comparison = blueprint.trim();
  const messages = commitMessages.map((m) => m.trim()).filter(Boolean);
  const canEmbed = cfg.enabled && comparison.length > 0 && messages.length > 0;

  if (canEmbed) {
    try {
      const [blueprintVector, ...messageVectors] = await getEmbeddingVectors(
        cfg.apiKey,
        cfg.baseUrl,
        cfg.model,
        cfg.dim,
        [comparison, ...messages],
        cfg.inputType,
        opts.fetchImpl,
      );
      const score = deviationFromVectors(blueprintVector, messageVectors);
      if (score !== null) return { score, method: "embeddings" };
    } catch {
      // Fall through to the lexical fallback; never surface provider errors.
    }
  }

  const score = deviationScore(blueprint, commitMessages);
  return { score, method: "lexical" };
}

export interface DeviationForMessagesResult {
  /** One deviation (0..1) per input message, null when a message cannot be compared. */
  scores: (number | null)[];
  /** The method actually used (or the pinned method when available). */
  method: DeviationMethod;
}

/**
 * Per-message deviations against a Blueprint using a pinned comparison method
 * — the same method that produced a stored headline score. Drives the
 * per-commit alignment dots so they use exactly the method the headline used
 * (Step 1 consistency: the dots previously always used the Phase 1 lexical
 * heuristic even when the headline was embeddings-based).
 *
 * When the pinned method is "embeddings" but embeddings are unavailable at
 * read time, this silently falls back to the lexical per-message score for
 * each message (mirroring `computeDeviation`'s fallback).
 */
export async function deviationForMessages(
  blueprint: string,
  messages: string[],
  method: DeviationMethod,
  opts: ComputeDeviationOptions = {},
): Promise<DeviationForMessagesResult> {
  const comparison = blueprint.trim();
  const scores: (number | null)[] = new Array(messages.length).fill(null);
  if (!comparison) return { scores, method: "lexical" };

  const indexed: { text: string; index: number }[] = [];
  messages.forEach((m, i) => {
    const text = m.trim();
    if (text) indexed.push({ text, index: i });
  });
  if (indexed.length === 0) return { scores, method: "lexical" };

  if (method === "embeddings") {
    const cfg = resolveEmbeddingsConfig(opts.env);
    if (cfg.enabled) {
      try {
        const vectors = await getEmbeddingVectors(
          cfg.apiKey,
          cfg.baseUrl,
          cfg.model,
          cfg.dim,
          [comparison, ...indexed.map((e) => e.text)],
          cfg.inputType,
          opts.fetchImpl,
        );
        const [blueprintVector, ...messageVectors] = vectors;
        indexed.forEach((entry, j) => {
          scores[entry.index] = deviationFromVectors(blueprintVector, [messageVectors[j]]);
        });
        return { scores, method: "embeddings" };
      } catch {
        // fall through to lexical per message
      }
    }
  }

  indexed.forEach((entry) => {
    scores[entry.index] = deviationScore(comparison, [entry.text]);
  });
  return { scores, method: "lexical" };
}