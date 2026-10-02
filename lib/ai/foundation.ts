/**
 * Optional NVIDIA Foundation-compliance layer (Phase 3 Foundation replacement).
 *
 * Deterministic Foundation evaluators (lib/engine/foundation-evaluators.ts)
 * resolve most rules from file paths, extensions, and commit messages on their
 * own. Rules they cannot decide return "insufficient"; this module lets a
 * model inspect the same minimal evidence — the rule text, commit messages,
 * and changed-file paths — and produce a structured verdict. It is:
 *
 *   - OPTIONAL: entirely skipped unless NVIDIA_FOUNDATION_API_KEY is set;
 *   - deterministic-first: only invoked for "insufficient" results, and its
 *     output is validated against the same three-value verdict model;
 *   - minimal-evidence: it never receives repository contents, secrets, or
 *     environment values, only the metadata Veben already holds;
 *   - safe by construction: non-success paths raise FoundationUnavailableError
 *     and the engine treats them as a plain "insufficient" — a model failure
 *     can never fabricate a violation.
 *
 * Configuration mirrors the revision/embeddings wrappers with a dedicated
 * env block (server-only, never NEXT_PUBLIC_*):
 *   NVIDIA_FOUNDATION_PROVIDER, NVIDIA_FOUNDATION_API_KEY,
 *   NVIDIA_FOUNDATION_BASE_URL, NVIDIA_FOUNDATION_MODEL
 */

import { z } from "zod";
import type { FoundationVerdict } from "@/lib/engine/foundation-evaluators";

export const NVIDIA_FOUNDATION_BASE_URL_DEFAULT = "https://integrate.api.nvidia.com/v1";
export const NVIDIA_FOUNDATION_MODEL_DEFAULT = "meta/llama-3.3-70b-instruct";
export const NVIDIA_FOUNDATION_PROVIDER_DEFAULT = "nvidia";

export interface NvidiaFoundationConfig {
  provider: "nvidia" | string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** Resolves the Foundation model configuration from env (never the client bundle). */
export function resolveFoundationNvidiaConfig(
  env: Record<string, string | undefined> = process.env,
): NvidiaFoundationConfig {
  return {
    provider: env.NVIDIA_FOUNDATION_PROVIDER ?? NVIDIA_FOUNDATION_PROVIDER_DEFAULT,
    baseUrl: (env.NVIDIA_FOUNDATION_BASE_URL ?? NVIDIA_FOUNDATION_BASE_URL_DEFAULT).replace(/\/+$/, ""),
    model: env.NVIDIA_FOUNDATION_MODEL ?? NVIDIA_FOUNDATION_MODEL_DEFAULT,
    apiKey: (env.NVIDIA_FOUNDATION_API_KEY ?? "").trim(),
  };
}

export function isFoundationNvidiaConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return resolveFoundationNvidiaConfig(env).apiKey.length > 0;
}

/** Marker for every "AI could not produce a verdict" condition. */
export class FoundationUnavailableError extends Error {
  constructor(reason: string = "foundation_unavailable", options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "FoundationUnavailableError";
  }
}

export interface AiFoundationVerdict {
  verdict: FoundationVerdict;
  summary: string;
  /** Commit sha the model attributed the verdict to, when it named one. */
  commitSha?: string;
  /** Changed-file paths the model attributed the verdict to, when it named any. */
  matchedFiles?: string[];
}

export interface FoundationAiContext {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  rule: string;
  /** Commit messages + changed files of the commits that could not be decided. */
  commits: Array<{ sha: string; message: string; files: string[] }>;
  /** Which deterministic intent was inconclusive (informational). */
  evaluator?: string;
  fetchImpl?: typeof fetch;
}

const MAX_RULE_CHARS = 400;
const MAX_COMMITS = 20;
const MAX_MESSAGE_CHARS = 300;
const MAX_FILES_PER_COMMIT = 12;
const MAX_FILE_CHARS = 160;
const MAX_SUMMARY_CHARS = 500;

const VERDICT_SCHEMA = z.object({
  verdict: z.enum(["satisfied", "violated", "insufficient"]),
  summary: z.string().trim().min(1),
  // Optional attribution. A `violated` answer should name the commit that
  // proves the breach, or at least one file it found in the listed evidence.
  // These are declarations only: the engine cross-checks them against the
  // commits that were actually sent and discards an unverifiable violation, so
  // the model cannot assert an anchor that was never offered to it.
  commitSha: z.string().trim().optional(),
  matchedFiles: z.array(z.string().trim().min(1)).optional(),
});

/** Builds the system + user messages sent to the model. */
export function buildFoundationVerdictMessages(
  rule: string,
  commits: FoundationAiContext["commits"],
): { system: string; user: string } {
  const ruleText = rule.trim().slice(0, MAX_RULE_CHARS);
  const lines = commits
    .slice(-MAX_COMMITS)
    .map((c) => {
      const files = c.files
        .slice(0, MAX_FILES_PER_COMMIT)
        .map((f) => f.slice(0, MAX_FILE_CHARS))
        .join(", ");
      return `- ${c.sha.slice(0, 7)} — ${c.message.slice(0, MAX_MESSAGE_CHARS)}${files ? ` [files: ${files}]` : ""}`;
    })
    .join("\n");

  const system = [
    "You are Veben's Foundation compliance reviewer.",
    "A Foundation rule is a non-negotiable project constraint written in plain language.",
    "Deterministic checks could not confirm whether recent commits respect the rule, so you are reviewing the only evidence available: commit messages and changed-file paths.",
    "Decide whether these commits SATISFY or VIOLATE the rule. Never invent facts that are not in the evidence.",
    "If the evidence genuinely cannot decide, return insufficient — do not guess.",
    "Respond with valid JSON ONLY, in exactly this shape and nothing else:",
    '{"verdict": "satisfied" | "violated" | "insufficient", "summary": "<one short sentence>", "commitSha": "<sha from the evidence, or omit>", "matchedFiles": ["<path from the evidence, or omit>"]}',
    "When the verdict is violated you MUST copy the commit sha (or a changed-file path) from the evidence above into commitSha or matchedFiles. Do not invent a sha. A violation without a named commit or file is rejected.",
  ].join("\n");

  const user = [
    "## Foundation rule",
    "<rule>",
    ruleText,
    "</rule>",
    "",
    "## Evidence (recent commits)",
    "<evidence>",
    lines || "(no commits provided)",
    "</evidence>",
  ].join("\n");

  return { system, user };
}

interface ChatCompletionResponse {
  choices?: { message?: { content?: unknown } }[];
}

/**
 * Parses the model output into an AiFoundationVerdict. Accepts a raw JSON
 * object or a ```json fenced block. Throws FoundationUnavailableError when the
 * output cannot be used, so a garbage response never mutates any state.
 */
export function extractFoundationVerdict(raw: string): AiFoundationVerdict {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new FoundationUnavailableError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new FoundationUnavailableError();
  }
  const result = VERDICT_SCHEMA.safeParse(parsed);
  if (!result.success) throw new FoundationUnavailableError();
  return {
    verdict: result.data.verdict,
    summary: result.data.summary.slice(0, MAX_SUMMARY_CHARS),
    ...(result.data.commitSha ? { commitSha: result.data.commitSha.slice(0, MAX_FILE_CHARS) } : {}),
    ...(result.data.matchedFiles && result.data.matchedFiles.length > 0
      ? { matchedFiles: result.data.matchedFiles.slice(0, MAX_FILES_PER_COMMIT).map((f) => f.slice(0, MAX_FILE_CHARS)) }
      : {}),
  };
}

/**
 * Calls the NVIDIA chat-completions endpoint for a Foundation verdict.
 * Every failure (network, HTTP status, malformed body) becomes
 * FoundationUnavailableError — never a raw provider error.
 */
export async function requestFoundationVerdict(ctx: FoundationAiContext): Promise<AiFoundationVerdict> {
  const apiKey = ctx.apiKey.trim();
  if (!apiKey) throw new FoundationUnavailableError("nvidia_not_configured");

  const { system, user } = buildFoundationVerdictMessages(ctx.rule, ctx.commits);
  const baseUrl = (ctx.baseUrl ?? NVIDIA_FOUNDATION_BASE_URL_DEFAULT).replace(/\/+$/, "");
  const model = ctx.model ?? NVIDIA_FOUNDATION_MODEL_DEFAULT;
  const fetchImpl = ctx.fetchImpl ?? fetch;

  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/chat/completions`, {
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
        temperature: 0,
        max_tokens: 400,
        stream: false,
      }),
    });
  } catch (cause) {
    throw new FoundationUnavailableError("nvidia_unreachable", { cause });
  }

  if (!res.ok) {
    throw new FoundationUnavailableError(`nvidia_http_${res.status}`);
  }

  const data = (await res.json().catch(() => null)) as ChatCompletionResponse | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new FoundationUnavailableError("nvidia_empty");
  }
  return extractFoundationVerdict(content);
}