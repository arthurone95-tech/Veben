import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cosineSimilarity,
  deviationFromVectors,
  deviationScore,
  resolveEmbeddingsConfig,
  EMBEDDING_DIM_DEFAULT,
  NVIDIA_EMBEDDING_MODEL_DEFAULT,
  NVIDIA_EMBEDDING_BASE_URL_DEFAULT,
} from "@/lib/ai/deviation";
import {
  computeDeviation,
  contentHash,
  deviationForMessages,
  embeddingComparisonAvailable,
} from "@/lib/engine/deviation-v2";

const { selectQueue, insertQueue, dbMock } = vi.hoisted(() => {
  const selectQueue: unknown[][] = [];
  const insertQueue: unknown[][] = [];
  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve(selectQueue.shift() ?? [])),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoNothing: vi.fn(() => Promise.resolve(insertQueue.shift() ?? [])),
      })),
    })),
  };
  return { selectQueue, insertQueue, dbMock };
});

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/db/schema", () => ({ deviationEmbeddings: {} }));

const ENABLED_ENV = {
  DEVIATION_EMBEDDINGS_ENABLED: "true",
  NVIDIA_EMBEDDING_API_KEY: "sk-test",
  NVIDIA_EMBEDDING_BASE_URL: "https://api.test.local/v1",
  NVIDIA_EMBEDDING_MODEL: "nvidia/test-embed-1",
};
const OFF_ENV = { DEVIATION_EMBEDDINGS_ENABLED: "false", NVIDIA_EMBEDDING_API_KEY: "sk-test" };

/** Fetch mock that returns a fixed vector per input text (echoed in order). */
function mockFetch(map: Record<string, number[]>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { input?: string[]; input_type?: string };
    const texts = body.input ?? [];
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: texts.map((t) => ({ embedding: map[t] ?? [0, 0] })) }),
    } as unknown as Response;
  });
}

describe("resolveEmbeddingsConfig", () => {
  it("enables only when the flag AND the API key are present", () => {
    expect(resolveEmbeddingsConfig(ENABLED_ENV).enabled).toBe(true);
    expect(resolveEmbeddingsConfig(OFF_ENV).enabled).toBe(false);
    expect(resolveEmbeddingsConfig({ DEVIATION_EMBEDDINGS_ENABLED: "true" }).enabled).toBe(false);
    expect(resolveEmbeddingsConfig({}).enabled).toBe(false);
  });

  it("supplies safe defaults and strips trailing slashes from the base URL", () => {
    const cfg = resolveEmbeddingsConfig({ DEVIATION_EMBEDDINGS_ENABLED: "true", NVIDIA_EMBEDDING_API_KEY: "k" });
    expect(cfg.model).toBe(NVIDIA_EMBEDDING_MODEL_DEFAULT);
    expect(cfg.model).toBe("nvidia/nemotron-3-embed-1b");
    expect(cfg.dim).toBe(EMBEDDING_DIM_DEFAULT);
    expect(cfg.dim).toBe(2048);
    expect(cfg.baseUrl).toBe(NVIDIA_EMBEDDING_BASE_URL_DEFAULT);
    expect(resolveEmbeddingsConfig(ENABLED_ENV).baseUrl).toBe("https://api.test.local/v1");
    expect(
      resolveEmbeddingsConfig({ ...ENABLED_ENV, NVIDIA_EMBEDDING_BASE_URL: "https://api.test.local/v1/" }).baseUrl,
    ).toBe("https://api.test.local/v1");
  });
});

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors and 0 for orthogonal ones", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  it("handles negative cosine by clamping to [0, 1]", () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBe(0);
  });

  it("returns null for mismatched or empty vectors", () => {
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBeNull();
    expect(cosineSimilarity([], [])).toBeNull();
  });
});

describe("deviationFromVectors", () => {
  it("is 0 when every message matches the blueprint", () => {
    expect(deviationFromVectors([1, 0], [[1, 0], [1, 0]])).toBeCloseTo(0);
  });

  it("is 1 when every message is orthogonal", () => {
    expect(deviationFromVectors([1, 0], [[0, 1]])).toBeCloseTo(1);
  });

  it("is bounded and null-safe", () => {
    expect(deviationFromVectors([], [[1]])).toBeNull();
    expect(deviationFromVectors([1, 0], [])).toBeNull();
    const score = deviationFromVectors([1, 0], [[0.5, 0.5]]);
    expect(score).not.toBeNull();
    expect(score!).toBeGreaterThanOrEqual(0);
    expect(score!).toBeLessThanOrEqual(1);
  });
});

describe("contentHash", () => {
  it("is deterministic and distinct per text", () => {
    expect(contentHash("hello world")).toBe(contentHash("hello world"));
    expect(contentHash("hello")).not.toBe(contentHash("world"));
  });
});

describe("embeddingComparisonAvailable", () => {
  it("reflects the resolved embedding config", () => {
    expect(embeddingComparisonAvailable(ENABLED_ENV)).toBe(true);
    expect(embeddingComparisonAvailable(OFF_ENV)).toBe(false);
  });
});

describe("deviationForMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    insertQueue.length = 0;
  });

  it("scores each message lexically when the pinned method is lexical", async () => {
    const result = await deviationForMessages("blueprint text", ["add offline sync", "fix pricing", ""], "lexical");
    expect(result.method).toBe("lexical");
    expect(result.scores).toHaveLength(3);
    expect(result.scores[0]).toBeCloseTo(deviationScore("blueprint text", ["add offline sync"])!);
    expect(result.scores[1]).toBeCloseTo(deviationScore("blueprint text", ["fix pricing"])!);
    expect(result.scores[2]).toBeNull();
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("scores each message with embeddings when available and returns per-message results", async () => {
    const V: Record<string, number[]> = { "blueprint text": [1, 0], "add offline sync": [1, 0], "fix pricing": [0, 1] };
    selectQueue.push([]); // cache empty on first call
    const fetchImpl = mockFetch(V);

    const result = await deviationForMessages("blueprint text", ["add offline sync", "fix pricing"], "embeddings", {
      env: ENABLED_ENV,
      fetchImpl,
    });

    expect(result.method).toBe("embeddings");
    expect(result.scores).toHaveLength(2);
    expect(result.scores[0]).toBeCloseTo(0); // identical vector -> zero deviation
    expect(result.scores[1]).toBeCloseTo(1); // orthogonal vector -> full deviation
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns an empty-blueprint lexical result with all-null per-message scores", async () => {
    const result = await deviationForMessages("", ["add offline sync"], "embeddings", { env: ENABLED_ENV });
    expect(result.method).toBe("lexical");
    expect(result.scores).toEqual([null]);
    expect(dbMock.select).not.toHaveBeenCalled();
  });

  it("falls back to lexical per-message when the pinned embeddings method cannot run", async () => {
    const result = await deviationForMessages("blueprint text", ["add offline sync", "fix pricing"], "embeddings", {
      env: OFF_ENV,
    });
    expect(result.method).toBe("lexical");
    expect(result.scores[0]).toBeCloseTo(deviationScore("blueprint text", ["add offline sync"])!);
    expect(dbMock.select).not.toHaveBeenCalled();
  });
});

describe("computeDeviation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selectQueue.length = 0;
    insertQueue.length = 0;
  });

  it("scores via embeddings when enabled and caches each text once", async () => {
    const TEXTS = ["blueprint text", "add offline sync", "fix pricing"];
    const V: Record<string, number[]> = { "blueprint text": [1, 0], "add offline sync": [1, 0], "fix pricing": [0, 1] };
    const cachedRows = TEXTS.map((t) => ({ contentHash: contentHash(t), vector: V[t] }));
    selectQueue.push([]); // first call: cache empty
    selectQueue.push(cachedRows); // second call: fully cached
    const fetchImpl = mockFetch(V);

    const first = await computeDeviation("blueprint text", ["add offline sync", "fix pricing"], {
      env: ENABLED_ENV,
      fetchImpl,
    });

    expect(first.method).toBe("embeddings");
    expect(first.score).toBeCloseTo((1 - (1 + 0) / 2));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining("/embeddings"),
      expect.objectContaining({
        body: expect.stringContaining('"input_type":"passage"'),
      }),
    );
    expect(dbMock.insert).toHaveBeenCalledTimes(1);

    const second = await computeDeviation("blueprint text", ["add offline sync", "fix pricing"], {
      env: ENABLED_ENV,
      fetchImpl,
    });
    expect(second.method).toBe("embeddings");
    expect(second.score).toBe(first.score);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // served entirely from cache
    expect(dbMock.insert).toHaveBeenCalledTimes(1); // no re-insert
  });

  it("returns the lexical fallback when the feature is off", async () => {
    const result = await computeDeviation("blueprint text", ["commit message"], { env: OFF_ENV });
    expect(result.method).toBe("lexical");
    expect(result.score).toBe(deviationScore("blueprint text", ["commit message"]));
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(dbMock.insert).not.toHaveBeenCalled();
  });

  it("falls back to lexical when the embedding API fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    const result = await computeDeviation("blueprint text", ["commit message"], {
      env: ENABLED_ENV,
      fetchImpl,
    });
    expect(result.method).toBe("lexical");
    expect(result.score).toBe(deviationScore("blueprint text", ["commit message"]));
  });

  it("returns null for both methods when there is nothing to compare", async () => {
    const result = await computeDeviation("", ["commit"] , { env: ENABLED_ENV });
    expect(result).toEqual({ score: null, method: "lexical" });
  });
});