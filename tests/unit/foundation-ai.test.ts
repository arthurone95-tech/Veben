import { describe, expect, it, vi } from "vitest";
import {
  NVIDIA_FOUNDATION_BASE_URL_DEFAULT,
  NVIDIA_FOUNDATION_MODEL_DEFAULT,
  buildFoundationVerdictMessages,
  extractFoundationVerdict,
  FoundationUnavailableError,
  isFoundationNvidiaConfigured,
  resolveFoundationNvidiaConfig,
  requestFoundationVerdict,
} from "@/lib/ai/foundation";

const COMMITS = [
  { sha: "abcdef1234567", message: "feat: add offline cache", files: ["src/cache/store.ts"] },
  { sha: "b0b0b0b0b0b0", message: "chore: wire env", files: ["services/gateway/.env.production"] },
];

describe("configuration", () => {
  it("disables itself without a key", () => {
    expect(isFoundationNvidiaConfigured({})).toBe(false);
    expect(isFoundationNvidiaConfigured({ NVIDIA_FOUNDATION_API_KEY: "  " })).toBe(false);
  });

  it("is enabled once a key is present", () => {
    expect(isFoundationNvidiaConfigured({ NVIDIA_FOUNDATION_API_KEY: "nvidia_k" })).toBe(true);
  });

  it("resolves defaults and trims the api key", () => {
    const config = resolveFoundationNvidiaConfig({ NVIDIA_FOUNDATION_API_KEY: "  nvidia_k  " });
    expect(config.apiKey).toBe("nvidia_k");
    expect(config.baseUrl).toBe(NVIDIA_FOUNDATION_BASE_URL_DEFAULT);
    expect(config.model).toBe(NVIDIA_FOUNDATION_MODEL_DEFAULT);
    expect(config.provider).toBe("nvidia");
  });

  it("honors overrides and strips a trailing slash from the base URL", () => {
    const config = resolveFoundationNvidiaConfig({
      NVIDIA_FOUNDATION_API_KEY: "k",
      NVIDIA_FOUNDATION_BASE_URL: "https://custom.example.com/v1///",
      NVIDIA_FOUNDATION_MODEL: "meta/llama-3.1-8b-instruct",
      NVIDIA_FOUNDATION_PROVIDER: "nvidia",
    });
    expect(config.baseUrl).toBe("https://custom.example.com/v1");
    expect(config.model).toBe("meta/llama-3.1-8b-instruct");
  });
});

describe("buildFoundationVerdictMessages", () => {
  it("sends the rule text and one line per commit with files", () => {
    const m = buildFoundationVerdictMessages("never commit api keys", COMMITS);
    expect(m.user).toContain("never commit api keys");
    expect(m.user).toContain("- abcdef1 — feat: add offline cache [files: src/cache/store.ts]");
    expect(m.user).toContain("- b0b0b0b — chore: wire env [files: services/gateway/.env.production]");
    expect(m.system).toContain("insufficient");
  });

  it("asks for a commit or file to back a violation", () => {
    // A violation the model cannot point at is rejected by the engine, so the
    // prompt has to ask for the attribution explicitly.
    const m = buildFoundationVerdictMessages("never commit api keys", COMMITS);
    expect(m.system).toContain("commitSha");
    expect(m.system).toContain("matchedFiles");
  });

  it("truncates long rules, messages, and file lists", () => {
    const longRule = "x".repeat(500);
    const longCommit = {
      sha: "abc",
      message: "m".repeat(600),
      files: Array.from({ length: 40 }, (_, i) => `path-${i}.ts`),
    };
    const m = buildFoundationVerdictMessages(longRule, [longCommit]);
    expect(m.user).toContain("x".repeat(400));
    expect(m.user).not.toContain("x".repeat(401));
    expect(m.user).not.toContain("m".repeat(301));
    expect(m.user).not.toContain("path-19.ts");
  });
});

describe("extractFoundationVerdict", () => {
  it("accepts a raw JSON object", () => {
    expect(extractFoundationVerdict('{"verdict":"satisfied","summary":"all clear"}')).toEqual({
      verdict: "satisfied",
      summary: "all clear",
    });
  });

  it("accepts a JSON-fenced block", () => {
    const raw = 'Sure! Here you go:\n```json\n{"verdict":"violated","summary":"credentials committed"}\n```';
    expect(extractFoundationVerdict(raw)).toEqual({
      verdict: "violated",
      summary: "credentials committed",
    });
  });

  it("throws on an invalid verdict value", () => {
    expect(() => extractFoundationVerdict('{"verdict":"maybe","summary":"?"}')).toThrow(
      FoundationUnavailableError,
    );
  });

  it("throws on an empty summary", () => {
    expect(() => extractFoundationVerdict('{"verdict":"violated","summary":"  "}')).toThrow(
      FoundationUnavailableError,
    );
  });

  it("throws on non-JSON output", () => {
    expect(() => extractFoundationVerdict("I think the rule was obeyed")).toThrow(
      FoundationUnavailableError,
    );
  });

  it("caps the summary length", () => {
    const verdict = extractFoundationVerdict(
      JSON.stringify({ verdict: "violated", summary: "s".repeat(900) }),
    );
    expect(verdict.summary).toHaveLength(500);
  });

  it("keeps the commit and files a violation names", () => {
    const verdict = extractFoundationVerdict(
      JSON.stringify({
        verdict: "violated",
        summary: "a credential was committed",
        commitSha: "abcdef1",
        matchedFiles: ["services/gateway/.env.production"],
      }),
    );
    expect(verdict).toEqual({
      verdict: "violated",
      summary: "a credential was committed",
      commitSha: "abcdef1",
      matchedFiles: ["services/gateway/.env.production"],
    });
  });

  it("ignores an empty or malformed attribution", () => {
    const verdict = extractFoundationVerdict(
      JSON.stringify({ verdict: "violated", summary: "s", commitSha: "  ", matchedFiles: [] }),
    );
    expect(verdict).toEqual({ verdict: "violated", summary: "s" });
  });
});

describe("requestFoundationVerdict", () => {
  const jsonResponse = (body: unknown): Response =>
    ({ ok: true, json: async () => body }) as unknown as Response;

  it("posts to the chat-completions endpoint with the bearer key", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        choices: [{ message: { content: '{"verdict":"satisfied","summary":"no signal of a breach"}' } }],
      }),
    ) as unknown as typeof fetch;

    const verdict = await requestFoundationVerdict({
      apiKey: "nv_secret",
      baseUrl: NVIDIA_FOUNDATION_BASE_URL_DEFAULT,
      model: NVIDIA_FOUNDATION_MODEL_DEFAULT,
      rule: "never commit api keys",
      commits: COMMITS,
      fetchImpl: fetchMock,
    });

    const url = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    const opts = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(url).toBe(`${NVIDIA_FOUNDATION_BASE_URL_DEFAULT}/chat/completions`);
    expect(opts.headers.Authorization).toBe("Bearer nv_secret");
    expect(opts.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(opts.body).temperature).toBe(0);
    expect(verdict).toEqual({ verdict: "satisfied", summary: "no signal of a breach" });
  });

  it("refuses to run without a key", async () => {
    await expect(
      requestFoundationVerdict({
        apiKey: "  ",
        rule: "never commit api keys",
        commits: COMMITS,
        fetchImpl: vi.fn() as unknown as typeof fetch,
      }),
    ).rejects.toThrow(FoundationUnavailableError);
  });

  it("maps HTTP failures to FoundationUnavailableError", async () => {
    const fetchMock = (async () => ({ ok: false, status: 401 })) as unknown as typeof fetch;
    await expect(
      requestFoundationVerdict({
        apiKey: "k",
        rule: "never commit api keys",
        commits: COMMITS,
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow(FoundationUnavailableError);
  });

  it("maps network failures to FoundationUnavailableError", async () => {
    const fetchMock = (async () => {
      throw new Error("dns");
    }) as unknown as typeof fetch;
    await expect(
      requestFoundationVerdict({
        apiKey: "k",
        rule: "never commit api keys",
        commits: COMMITS,
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow(FoundationUnavailableError);
  });

  it("maps empty model output to FoundationUnavailableError", async () => {
    const fetchMock = (async () => jsonResponse({ choices: [] })) as unknown as typeof fetch;
    await expect(
      requestFoundationVerdict({
        apiKey: "k",
        rule: "never commit api keys",
        commits: COMMITS,
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow(FoundationUnavailableError);
  });
});