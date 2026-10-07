/**
 * Revision-suggestion engine for M4 (NVIDIA).
 *
 * Veben's Phase 3 revision suggestions call NVIDIA's OpenAI-compatible
 * chat-completions endpoint over a plain `fetch` client (no OpenAI SDK).
 * Provider, endpoint, and model are isolated behind dedicated environment
 * variables so they can be swapped independently of the embeddings config:
 *
 *   NVIDIA_REVISION_PROVIDER   - provider label (default "nvidia")
 *   NVIDIA_REVISION_API_KEY    - required NVIDIA API key (user-supplied)
 *   NVIDIA_REVISION_BASE_URL   - endpoint base URL (default NVIDIA integrated API)
 *   NVIDIA_REVISION_MODEL      - model id (default below)
 *
 * `NVIDIA_REVISION_BASE_URL` and `NVIDIA_REVISION_MODEL` are explicitly
 * configurable at runtime/configuration time through `process.env` (e.g.
 * `.env.local`). If a variable is absent the safe default is used — see
 * `resolveNvidiaConfig`.
 *
 * Every non-success path raises `RevisionUnavailableError`; the server action
 * maps it to the single user-friendly "unavailable" state. This module never
 * reads secrets and never logs raw provider responses or prompt payloads.
 */

import { z } from "zod";
import { fetchWithProviderTimeout, ProviderTimeoutError } from "@/lib/ai/provider-timeout";

export const NVIDIA_REVISION_BASE_URL_DEFAULT = "https://integrate.api.nvidia.com/v1";
/**
 * `moonshotai/kimi-k3` was the default here and had to go.
 *
 * Measured live against the same revision prompt: **123 seconds** for 32
 * completion tokens. It was survivable only because nothing bounded the call -
 * the first version of this wrapper had no timeout, so a user asking for a
 * revision waited two minutes and most likely navigated away. With the ceiling in
 * `provider-timeout.ts` the same request now fails in 12 seconds with a
 * `nvidia_timeout_after_12000ms` code, which is correct behaviour pointed at the
 * wrong model. A model that cannot answer inside the ceiling is not configured.
 *
 * `nvidia/nemotron-3-super-120b-a12b` produces the required JSON in ~4s for the
 * same prompt. See docs/14.
 */
export const NVIDIA_REVISION_MODEL_DEFAULT = "nvidia/nemotron-3-super-120b-a12b";
export const NVIDIA_REVISION_PROVIDER_DEFAULT = "nvidia";

export interface NvidiaEnvConfig {
  provider: string;
  baseUrl: string;
  model: string;
}

/**
 * Resolves the NVIDIA revision endpoint configuration from environment
 * variables, falling back to the safe defaults when a variable is absent. Lets
 * the owner swap the model or endpoint via `.env.local` without touching
 * application code. Never exposed to the client bundle (no NEXT_PUBLIC_*).
 */
export function resolveNvidiaConfig(
  env: Record<string, string | undefined> = process.env,
): NvidiaEnvConfig {
  const provider = env.NVIDIA_REVISION_PROVIDER ?? NVIDIA_REVISION_PROVIDER_DEFAULT;
  const baseUrl = (env.NVIDIA_REVISION_BASE_URL ?? NVIDIA_REVISION_BASE_URL_DEFAULT).replace(/\/+$/, "");
  const model = env.NVIDIA_REVISION_MODEL ?? NVIDIA_REVISION_MODEL_DEFAULT;
  return { provider, baseUrl, model };
}

export interface RevisionSuggestion {
  /** Full proposed revised Blueprint (plain text or Markdown). */
  content: string;
  /** Proposed reason for the revision. */
  reason: string;
}

/** Marker for every "AI could not produce a suggestion" condition. */
export class RevisionUnavailableError extends Error {
  /** Machine-readable cause. Stable, so operators can count outages by reason. */
  readonly code: string;

  constructor(
    reason: string = "revision_unavailable",
    options?: { cause?: unknown },
  ) {
    super(reason, options);
    this.name = "RevisionUnavailableError";
    this.code = reason;
  }
}

export interface RevisionRequestContext {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  blueprint: string;
  commitMessages: string[];
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Overridable for tests; production uses `PROVIDER_TIMEOUT_MS`. */
  timeoutMs?: number;
}

const MAX_BLUEPRINT_CHARS = 8000;
const MAX_COMMIT_CHARS = 300;
const MAX_COMMITS = 8;
const MAX_CONTENT_CHARS = 20000;
const MAX_REASON_CHARS = 2000;

const SUGGESTION_SCHEMA = z.object({
  content: z.string().trim().min(1),
  reason: z.string().trim().min(1),
});

/** Builds the system + user messages sent to the NVIDIA model. */
export function buildRevisionMessages(
  blueprint: string,
  commitMessages: string[],
): { system: string; user: string } {
  const blueprintText = blueprint.trim().slice(0, MAX_BLUEPRINT_CHARS);
  const list = commitMessages
    .map((m) => m.trim().slice(0, MAX_COMMIT_CHARS))
    .filter(Boolean)
    .slice(-MAX_COMMITS);
  const commitsText = list.length
    ? list.map((m, i) => `${i + 1}. ${m}`).join("\n")
    : "(no recent commit messages available)";

  const system = [
    "You are Veben's revision analyst. Veben connects a project's written intent (the Blueprint / True North) with what was actually built (its commit history).",
    "When a project has drifted, you propose a revision that keeps the Blueprint honest.",
    "Produce a revised Blueprint that:",
    "- realigns the intent with what the team demonstrably built, without inventing features that are not visible in the commits;",
    "- keeps unchanged sections verbatim;",
    "- uses the same format as the input Blueprint (plain text or Markdown).",
    "Also produce a concise reason (one short paragraph) explaining why the intent changed.",
    "Respond with valid JSON ONLY, in exactly this shape and nothing else:",
    '{"content": "<the full revised Blueprint>", "reason": "<the reason>"}',
  ].join("\n");

  const user = [
    "## Current Blueprint",
    "<blueprint>",
    blueprintText,
    "</blueprint>",
    "",
    "## Recent commit messages",
    "<commits>",
    commitsText,
    "</commits>",
  ].join("\n");

  return { system, user };
}

interface ChatCompletionResponse {
  choices?: { message?: { content?: unknown } }[];
}

/**
 * Parses the model output into a `RevisionSuggestion`. Accepts a raw JSON
 * object, a ```json fenced block (with or without trailing prose), or a plain
 * object embedded in surrounding text. Throws `RevisionUnavailableError` when
 * the output cannot be used, so a garbage response never "succeeds".
 */
export function extractSuggestion(raw: string): RevisionSuggestion {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new RevisionUnavailableError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new RevisionUnavailableError();
  }
  const result = SUGGESTION_SCHEMA.safeParse(parsed);
  if (!result.success) throw new RevisionUnavailableError();
  return {
    content: result.data.content.slice(0, MAX_CONTENT_CHARS),
    reason: result.data.reason.slice(0, MAX_REASON_CHARS),
  };
}

/**
 * Calls the NVIDIA chat-completions endpoint and returns the suggestion.
 * Every failure (network, HTTP status, timeout, malformed body) becomes
 * `RevisionUnavailableError` — never a raw provider error.
 *
 * The call runs under `fetchWithProviderTimeout` for the same reason the
 * Foundation wrapper does: this is reached from a revision request, and a
 * provider that never answers must not hold that request open.
 */
export async function requestRevisionSuggestion(
  ctx: RevisionRequestContext,
): Promise<RevisionSuggestion> {
  const apiKey = ctx.apiKey.trim();
  if (!apiKey) throw new RevisionUnavailableError("nvidia_not_configured");

  const { system, user } = buildRevisionMessages(ctx.blueprint, ctx.commitMessages);
  const baseUrl = (ctx.baseUrl ?? NVIDIA_REVISION_BASE_URL_DEFAULT).replace(/\/+$/, "");
  const model = ctx.model ?? NVIDIA_REVISION_MODEL_DEFAULT;

  let res: Response;
  try {
    res = await fetchWithProviderTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          temperature: 0.3,
          max_tokens: 1200,
          stream: false,
        }),
      },
      { fetchImpl: ctx.fetchImpl, timeoutMs: ctx.timeoutMs },
    );
  } catch (cause) {
    if (cause instanceof ProviderTimeoutError) {
      throw new RevisionUnavailableError(`nvidia_timeout_after_${cause.timeoutMs}ms`, { cause });
    }
    throw new RevisionUnavailableError("nvidia_unreachable", { cause });
  }

  if (!res.ok) {
    // Do not surface status or body text beyond the marker.
    throw new RevisionUnavailableError(`nvidia_http_${res.status}`);
  }

  const data = (await res.json().catch(() => null)) as ChatCompletionResponse | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new RevisionUnavailableError("nvidia_empty");
  }
  return extractSuggestion(content);
}