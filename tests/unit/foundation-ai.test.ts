import { describe, expect, it, vi } from "vitest";
import {
  MAX_FOUNDATION_AI_COMMITS,
  NVIDIA_FOUNDATION_BASE_URL_DEFAULT,
  NVIDIA_FOUNDATION_MODEL_DEFAULT,
  buildFoundationVerdictMessages,
  extractFoundationVerdict,
  FoundationUnavailableError,
  isFoundationNvidiaConfigured,
  resolveFoundationNvidiaConfig,
  resolveNamedCommit,
  requestFoundationVerdict,
  selectCommitsForFoundationAi,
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

describe("resolveNamedCommit", () => {
  // Real Git shas are 40 characters. Every fixture in this file used to be six,
  // which is exactly why the abbreviation bug survived: at six characters the
  // abbreviated form and the full form are the same string and nothing fails.
  const OFFERED = [
    "abcdef1234567890abcdef1234567890abcdef12",
    "b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0",
  ];

  it("resolves the abbreviation the prompt actually shows", () => {
    expect(resolveNamedCommit(OFFERED, "abcdef1")).toBe(OFFERED[0]);
  });

  it("resolves a full sha unchanged", () => {
    expect(resolveNamedCommit(OFFERED, OFFERED[1])).toBe(OFFERED[1]);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(resolveNamedCommit(OFFERED, "  ABCDEF1  ")).toBe(OFFERED[0]);
  });

  it("refuses an abbreviation too short to be one", () => {
    // "a" would match exactly one commit, and accepting it would let a one
    // character guess claim whichever commit happens to start with it.
    expect(resolveNamedCommit(OFFERED, "a")).toBeNull();
    expect(resolveNamedCommit(OFFERED, "abcdef")).toBeNull();
  });

  it("refuses an ambiguous abbreviation rather than guessing", () => {
    // Two of the offered commits genuinely share a seven-character prefix, so
    // the abbreviation identifies two candidates. Picking one would be inventing
    // an attribution, which is the thing the check exists to prevent.
    const ambiguous = ["abc1111aaaa", "abc1111bbbb"];
    expect(resolveNamedCommit(ambiguous, "abc1111")).toBeNull();
    // ...while a longer abbreviation that distinguishes them still resolves.
    expect(resolveNamedCommit(ambiguous, "abc1111a")).toBe(ambiguous[0]);
  });

  it("refuses a commit that was never offered", () => {
    expect(resolveNamedCommit(OFFERED, "deadbee")).toBeNull();
  });

  it("refuses an absent or empty name", () => {
    expect(resolveNamedCommit(OFFERED, undefined)).toBeNull();
    expect(resolveNamedCommit(OFFERED, "   ")).toBeNull();
  });
});

describe("selectCommitsForFoundationAi", () => {
  const many = Array.from({ length: MAX_FOUNDATION_AI_COMMITS + 5 }, (_, i) => ({
    sha: `${i.toString(16).padStart(7, "0")}${"b".repeat(33)}`,
    message: `chore: change ${i}`,
    files: [`src/file-${i}.ts`],
  }));

  it("keeps the newest commits, which is the end of the window", () => {
    const selected = selectCommitsForFoundationAi(many);
    expect(selected).toHaveLength(MAX_FOUNDATION_AI_COMMITS);
    expect(selected[0].message).toBe(`chore: change 5`);
    expect(selected.at(-1)?.message).toBe(`chore: change ${MAX_FOUNDATION_AI_COMMITS + 4}`);
  });

  it("returns everything when the window is inside the cap", () => {
    expect(selectCommitsForFoundationAi(many.slice(0, 3))).toHaveLength(3);
  });

  it("agrees with the prompt, so the cross-check cannot outrun the evidence", () => {
    // The engine validates the model's attribution against this set. If the two
    // disagreed, a stored verdict could name a commit the prompt never showed.
    const shown = selectCommitsForFoundationAi(many);
    const { user } = buildFoundationVerdictMessages("r", many);
    for (const commit of shown) {
      expect(user).toContain(`- ${commit.sha.slice(0, 7)}`);
    }
    for (const dropped of many.slice(0, 5)) {
      expect(user).not.toContain(`- ${dropped.sha.slice(0, 7)}`);
    }
  });
});

describe("the timeout ceiling", () => {
  const hanging = () => new Promise<Response>(() => {}) as Promise<Response>;

  it("gives up on a provider that never answers", async () => {
    await expect(
      requestFoundationVerdict({
        apiKey: "k",
        rule: "never commit api keys",
        commits: COMMITS,
        fetchImpl: hanging as unknown as typeof fetch,
        timeoutMs: 20,
      }),
    ).rejects.toThrow(FoundationUnavailableError);
  });

  it("reports a timeout as its own code, not as an unreachable host", async () => {
    // These send an operator to different places: one is a socket problem, the
    // other is a provider that accepted the connection and stopped answering.
    const error = await requestFoundationVerdict({
      apiKey: "k",
      rule: "never commit api keys",
      commits: COMMITS,
      fetchImpl: hanging as unknown as typeof fetch,
      timeoutMs: 20,
    }).catch((e: unknown) => e as FoundationUnavailableError);

    expect(error).toBeInstanceOf(FoundationUnavailableError);
    expect((error as FoundationUnavailableError).code).toBe("nvidia_timeout_after_20ms");
  });

  it("aborts the underlying request when the ceiling is reached", async () => {
    let seen: AbortSignal | undefined;
    const spy = vi.fn((_url: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return hanging();
    }) as unknown as typeof fetch;

    await requestFoundationVerdict({
      apiKey: "k",
      rule: "never commit api keys",
      commits: COMMITS,
      fetchImpl: spy,
      timeoutMs: 20,
    }).catch(() => undefined);

    expect(seen).toBeInstanceOf(AbortSignal);
    expect(seen?.aborted).toBe(true);
  });

  it("does not time out a provider that answers in time", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"verdict":"satisfied","summary":"clear"}' } }],
      }),
    })) as unknown as typeof fetch;

    const verdict = await requestFoundationVerdict({
      apiKey: "k",
      rule: "never commit api keys",
      commits: COMMITS,
      fetchImpl: fetchMock,
      timeoutMs: 5_000,
    });
    expect(verdict.verdict).toBe("satisfied");
  });
});

describe("failure codes", () => {
  const call = async (fetchImpl: typeof fetch) =>
    requestFoundationVerdict({
      apiKey: "k",
      rule: "never commit api keys",
      commits: COMMITS,
      fetchImpl,
      timeoutMs: 1_000,
    });

  const status = (code: number) =>
    (async () => ({ ok: false, status: code })) as unknown as typeof fetch;

  const codeOf = async (promise: Promise<unknown>) => {
    const error = await promise.catch((e: unknown) => e as FoundationUnavailableError);
    return (error as FoundationUnavailableError).code;
  };

  it("separates a rate limit from an outage from a bad key", async () => {
    expect(await codeOf(call(status(429)))).toBe("nvidia_rate_limited");
    expect(await codeOf(call(status(401)))).toBe("nvidia_auth_failed");
    expect(await codeOf(call(status(403)))).toBe("nvidia_auth_failed");
    expect(await codeOf(call(status(503)))).toBe("nvidia_server_error_503");
    expect(await codeOf(call(status(418)))).toBe("nvidia_http_418");
  });

  it("names an unreachable provider and an unusable answer differently", async () => {
    const unreachable = (async () => {
      throw new Error("dns");
    }) as unknown as typeof fetch;
    expect(await codeOf(call(unreachable))).toBe("nvidia_unreachable");

    const empty = (async () => ({
      ok: true,
      json: async () => ({ choices: [] }),
    })) as unknown as typeof fetch;
    expect(await codeOf(call(empty))).toBe("nvidia_empty");
  });

  it("assigns a distinct code to each unusable-output shape", () => {
    // Prose is a prompt or model problem, broken JSON usually a truncation, and
    // a schema violation usually the schema itself. One opaque marker sent all
    // three to the same investigation.
    const codeOfSync = (raw: string) => {
      try {
        extractFoundationVerdict(raw);
        return null;
      } catch (e) {
        return (e as FoundationUnavailableError).code;
      }
    };
    expect(codeOfSync("the rule looks respected to me")).toBe("nvidia_no_json_object");
    expect(codeOfSync("{not json}")).toBe("nvidia_malformed_json");
    expect(codeOfSync('{"verdict":"maybe","summary":"?"}')).toBe("nvidia_invalid_verdict");
    expect(codeOfSync('{"verdict":"violated","summary":"  "}')).toBe("nvidia_invalid_verdict");
  });
});