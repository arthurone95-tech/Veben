import { describe, expect, it, vi } from "vitest";
import {
  NVIDIA_REVISION_BASE_URL_DEFAULT,
  NVIDIA_REVISION_MODEL_DEFAULT,
  RevisionUnavailableError,
  buildRevisionMessages,
  extractSuggestion,
  requestRevisionSuggestion,
  resolveNvidiaConfig,
} from "@/lib/ai/revisions";

const VALID_JSON = JSON.stringify({ content: "Revised intent", reason: "Team pivoted" });

function okResponse(chunk: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => chunk,
  } as unknown as Response;
}

describe("buildRevisionMessages", () => {
  it("embeds the blueprint and recent commit messages", () => {
    const { system, user } = buildRevisionMessages("True North: semantic layer", ["feat: api", "fix: auth"]);
    expect(system).toContain('{"content": "<the full revised Blueprint>"');
    expect(user).toContain("True North: semantic layer");
    expect(user).toContain("1. feat: api");
    expect(user).toContain("2. fix: auth");
  });

  it("caps the commit list at the last 8 messages", () => {
    const messages = Array.from({ length: 12 }, (_, i) => `commit ${i}`);
    const { user } = buildRevisionMessages("bp", messages);
    const bullets = (user.match(/^\d+\. /gm) ?? []).length;
    expect(bullets).toBe(8);
    expect(user).toContain("commit 11");
    expect(user).not.toContain("commit 0");
  });
});

describe("extractSuggestion", () => {
  it("parses a bare JSON object", () => {
    expect(extractSuggestion(VALID_JSON)).toEqual({ content: "Revised intent", reason: "Team pivoted" });
  });

  it("parses a ```json fenced block with surrounding prose", () => {
    const raw = 'Here is the proposal:\n```json\n{"content":"c","reason":"r"}\n```\nLet me know.';
    expect(extractSuggestion(raw)).toEqual({ content: "c", reason: "r" });
  });

  it("parses a bare JSON object embedded in prose", () => {
    expect(extractSuggestion(`Answer: ${VALID_JSON}`)).toEqual({
      content: "Revised intent",
      reason: "Team pivoted",
    });
  });

  it("throws RevisionUnavailableError on malformed output", () => {
    for (const bad of ["", "no json here", '{"content": 42, "reason": "r"}', "{not json"]) {
      expect(() => extractSuggestion(bad)).toThrow(RevisionUnavailableError);
    }
  });
});

describe("resolveNvidiaConfig", () => {
  it("returns the safe defaults when no environment variables are set", () => {
    expect(resolveNvidiaConfig({})).toEqual({
      provider: "nvidia",
      baseUrl: NVIDIA_REVISION_BASE_URL_DEFAULT,
      model: NVIDIA_REVISION_MODEL_DEFAULT,
    });
  });

  it("reads NVIDIA_REVISION_BASE_URL and NVIDIA_REVISION_MODEL from the environment", () => {
    expect(
      resolveNvidiaConfig({
        NVIDIA_REVISION_PROVIDER: "nvidia",
        NVIDIA_REVISION_BASE_URL: "https://proxy.example/v1",
        NVIDIA_REVISION_MODEL: "custom/model",
      }),
    ).toEqual({
      provider: "nvidia",
      baseUrl: "https://proxy.example/v1",
      model: "custom/model",
    });
  });

  it("honors a custom provider label", () => {
    expect(resolveNvidiaConfig({ NVIDIA_REVISION_PROVIDER: "acme" }).provider).toBe("acme");
  });

  it("normalizes a trailing slash on the base URL", () => {
    expect(resolveNvidiaConfig({ NVIDIA_REVISION_BASE_URL: "https://proxy.example/v1/" }).baseUrl).toBe(
      "https://proxy.example/v1",
    );
  });
});

describe("requestRevisionSuggestion", () => {
  it("posts to the NVIDIA endpoint and returns the parsed suggestion", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      okResponse({ choices: [{ message: { content: VALID_JSON } }] }),
    );
    const result = await requestRevisionSuggestion({
      apiKey: "nvk-test",
      blueprint: "bp",
      commitMessages: ["c1"],
      fetchImpl,
    });
    expect(result).toEqual({ content: "Revised intent", reason: "Team pivoted" });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${NVIDIA_REVISION_BASE_URL_DEFAULT}/chat/completions`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer nvk-test");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe(NVIDIA_REVISION_MODEL_DEFAULT);
    expect(body.stream).toBe(false);
    expect(body.messages[0].role).toBe("system");
    expect(body.messages[1].role).toBe("user");
  });

  it("honors custom baseUrl and model", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      okResponse({ choices: [{ message: { content: VALID_JSON } }] }),
    );
    await requestRevisionSuggestion({
      apiKey: "nvk-test",
      baseUrl: "https://proxy.example/v1/",
      model: "x",
      blueprint: "bp",
      commitMessages: [],
      fetchImpl,
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://proxy.example/v1/chat/completions");
    expect(JSON.parse(init.body as string).model).toBe("x");
  });

  it("throws RevisionUnavailableError on non-2xx provider response", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse({ error: "n/a" }, 429));
    await expect(
      requestRevisionSuggestion({ apiKey: "k", blueprint: "bp", commitMessages: [], fetchImpl }),
    ).rejects.toBeInstanceOf(RevisionUnavailableError);
  });

  it("throws RevisionUnavailableError when the transport fails", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(
      requestRevisionSuggestion({ apiKey: "k", blueprint: "bp", commitMessages: [], fetchImpl }),
    ).rejects.toBeInstanceOf(RevisionUnavailableError);
  });

  it("throws RevisionUnavailableError on malformed body or empty content", async () => {
    for (const chunk of [
      { choices: [] },
      { choices: [{ message: { content: "" } }] },
      { choices: [{ message: { content: "nothing" } }] },
      null,
    ]) {
      const fetchImpl = vi.fn().mockResolvedValue(okResponse(chunk));
      await expect(
        requestRevisionSuggestion({ apiKey: "k", blueprint: "bp", commitMessages: [], fetchImpl }),
      ).rejects.toBeInstanceOf(RevisionUnavailableError);
    }
  });

  it("never calls fetch when the api key is blank", async () => {
    const fetchImpl = vi.fn();
    await expect(
      requestRevisionSuggestion({ apiKey: "  ", blueprint: "bp", commitMessages: [], fetchImpl }),
    ).rejects.toBeInstanceOf(RevisionUnavailableError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("gives up on a provider that never answers", async () => {
    // A revision suggestion is requested from a UI action. Without a ceiling, a
    // provider that accepts the connection and stops responding holds that
    // request open indefinitely.
    const never = () => new Promise<Response>(() => {});
    const error = await requestRevisionSuggestion({
      apiKey: "k",
      blueprint: "bp",
      commitMessages: [],
      fetchImpl: never as unknown as typeof fetch,
      timeoutMs: 20,
    }).catch((e: unknown) => e as RevisionUnavailableError);

    expect(error).toBeInstanceOf(RevisionUnavailableError);
    expect((error as RevisionUnavailableError).code).toBe("nvidia_timeout_after_20ms");
  });

  it("aborts the underlying request when the ceiling is reached", async () => {
    let seen: AbortSignal | undefined;
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;

    await requestRevisionSuggestion({
      apiKey: "k",
      blueprint: "bp",
      commitMessages: [],
      fetchImpl,
      timeoutMs: 20,
    }).catch(() => undefined);

    expect(seen).toBeInstanceOf(AbortSignal);
    expect(seen?.aborted).toBe(true);
  });

  it("passes an abort signal on the happy path too", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      okResponse({ choices: [{ message: { content: VALID_JSON } }] }),
    );
    await requestRevisionSuggestion({
      apiKey: "k",
      blueprint: "bp",
      commitMessages: [],
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 5_000,
    });
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});