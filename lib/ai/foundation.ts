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
 *   - bounded: every call runs under `fetchWithProviderTimeout`, so a provider
 *     that accepts a connection and never answers cannot hold a capture open;
 *   - safe by construction: non-success paths raise FoundationUnavailableError
 *     carrying a distinct cause code, and the engine treats them all as a plain
 *     "insufficient" - a model failure can never fabricate a violation, and an
 *     outage is logged rather than silently mistaken for a considered opinion.
 *
 * Configuration mirrors the revision/embeddings wrappers with a dedicated
 * env block (server-only, never NEXT_PUBLIC_*):
 *   NVIDIA_FOUNDATION_PROVIDER, NVIDIA_FOUNDATION_API_KEY,
 *   NVIDIA_FOUNDATION_BASE_URL, NVIDIA_FOUNDATION_MODEL
 */

import { z } from "zod";
import type { FoundationVerdict } from "@/lib/engine/foundation-evaluators";
import { fetchWithProviderTimeout, ProviderTimeoutError } from "@/lib/ai/provider-timeout";

export const NVIDIA_FOUNDATION_BASE_URL_DEFAULT = "https://integrate.api.nvidia.com/v1";
/**
 * `meta/llama-3.3-70b-instruct` was the default here and had to go.
 *
 * NVIDIA answered `410 Gone` for it: the model is retired from the integrated
 * endpoint, while `/models` no longer lists it either. Because the failure mode
 * is an HTTP status rather than a crash, and because the engine deliberately
 * degrades every provider fault to `insufficient`, Layer 2 was not broken -
 * it was *absent*, reporting honestly that it had not enough signal on every
 * rule, forever. The 410 only became visible once the failure carried a code.
 *
 * This model answers the verdict prompt in 1-3s, returns the JSON shape without
 * being reined in, and - the reason it is worth naming - copies back the
 * seven-character commit abbreviation exactly as the prompt shows it, which is
 * what makes the attribution path in `resolveNamedCommit` exercisable at all.
 *
 * Verified against the live endpoint; see docs/14.
 */
export const NVIDIA_FOUNDATION_MODEL_DEFAULT = "nvidia/nemotron-3-super-120b-a12b";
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
  /** Machine-readable cause. Stable, so operators can count outages by reason. */
  readonly code: string;

  constructor(reason: string = "foundation_unavailable", options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "FoundationUnavailableError";
    this.code = reason;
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
  commits: Array<{
    sha: string;
    message: string;
    files: string[];
    /** Bounded per-file diff hunks (already capped upstream; further truncated here). */
    fileDiffs?: Record<string, string | null>;
  }>;
  /** Which deterministic intent was inconclusive (informational). */
  evaluator?: string;
  fetchImpl?: typeof fetch;
  /** Overridable for tests; production uses `PROVIDER_TIMEOUT_MS`. */
  timeoutMs?: number;
}

const MAX_RULE_CHARS = 400;
const MAX_MESSAGE_CHARS = 300;
const MAX_FILES_PER_COMMIT = 12;
const MAX_FILE_CHARS = 160;
const MAX_SUMMARY_CHARS = 500;
/** Characters of a sha shown to the model. Git's own abbreviation length. */
const SHA_ABBREVIATION_CHARS = 7;
/** Bounded diff context for Layer 2 (ephemeral). */
const MAX_DIFF_CHARS_PER_FILE = 1024;
const MAX_DIFF_CHARS_TOTAL = 1500;

/**
 * Newest commits the model is shown.
 *
 * Exported, and reached through `selectCommitsForFoundationAi`, because the
 * engine has to cross-check the model's attribution against *exactly* the set
 * that was sent. The old arrangement validated against every commit the window
 * held while the prompt showed a slice of it, so the promise that a stored
 * verdict traces to evidence the model actually saw was true only when the
 * window was shorter than the cap. Sharing one function makes the two incapable
 * of drifting apart.
 */
export const MAX_FOUNDATION_AI_COMMITS = 20;

/** The commits the prompt builder will actually show, newest last. */
export function selectCommitsForFoundationAi<T extends { sha: string }>(commits: T[]): T[] {
  return commits.slice(-MAX_FOUNDATION_AI_COMMITS);
}

/**
 * Resolve a commit the model named to a full sha from the commits it was shown.
 *
 * ## The bug this exists for
 *
 * The prompt abbreviates every sha to seven characters, because that is what a
 * human reads in a log. The engine then demanded an exact full-sha match. A
 * model that followed the instruction perfectly - copying the identifier it was
 * given - was rejected every single time, so `commitSha` could never validate
 * and every violation silently fell back to file-path attribution. Worse, it was
 * untestable: every fixture used a six-character sha, where abbreviating is a
 * no-op and the two forms coincide.
 *
 * ## Why abbreviation is accepted at all
 *
 * It is not a loosening. The set of candidate shas is the set we sent, so an
 * abbreviation either resolves to exactly one of them or to nothing. The model
 * still cannot name a commit it was not shown, which is the property that
 * matters, and it no longer has to guess a form it was never given.
 *
 * Two guards keep that honest:
 *
 *   - an abbreviation must be at least `SHA_ABBREVIATION_CHARS` long, so a
 *     one- or two-character guess cannot claim the single commit it happens to
 *     match;
 *   - it must be unique among the offered shas. An ambiguous abbreviation is
 *     refused rather than guessed, because picking one of two candidates is an
 *     invented attribution.
 *
 * A full, exact sha always resolves regardless of length.
 */
export function resolveNamedCommit(offered: string[], named: string | undefined): string | null {
  const wanted = named?.trim().toLowerCase();
  if (!wanted) return null;

  const exact = offered.find((sha) => sha.toLowerCase() === wanted);
  if (exact) return exact;

  if (wanted.length < SHA_ABBREVIATION_CHARS) return null;

  const matches = offered.filter((sha) => sha.toLowerCase().startsWith(wanted));
  return matches.length === 1 ? matches[0] : null;
}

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
  let totalDiff = 0;
  const diffSections: string[] = [];

  const lines = selectCommitsForFoundationAi(commits)
    .map((c) => {
      const files = c.files
        .slice(0, MAX_FILES_PER_COMMIT)
        .map((f) => f.slice(0, MAX_FILE_CHARS))
        .join(", ");
      const shaAbbrev = c.sha.slice(0, SHA_ABBREVIATION_CHARS);
      let diffBlock = "";
      if (c.fileDiffs) {
        for (const file of c.files.slice(0, MAX_FILES_PER_COMMIT)) {
          const key = file;
          const patch = c.fileDiffs[key];
          if (patch && patch.trim()) {
            let p = patch;
            if (p.length > MAX_DIFF_CHARS_PER_FILE) {
              p = p.slice(0, MAX_DIFF_CHARS_PER_FILE);
            }
            if (totalDiff + p.length > MAX_DIFF_CHARS_TOTAL) break;
            diffBlock += `\n### ${key}\n\`\`\`diff\n${p}\n\`\`\`\n`;
            totalDiff += p.length;
          }
        }
      }
      if (diffBlock) {
        diffSections.push(`#### Commit ${shaAbbrev}\n${diffBlock}`);
      }
      return `- ${shaAbbrev} — ${c.message.slice(0, MAX_MESSAGE_CHARS)}${files ? ` [files: ${files}]` : ""}`;
    })
    .join("\n");

  const system = [
    "You are Veben's Foundation compliance reviewer.",
    "A Foundation rule is a non-negotiable project constraint written in plain language.",
    "Deterministic checks could not confirm whether recent commits respect the rule, so you are reviewing the evidence provided.",
    "When code diffs are included below, they are bounded git diff hunks for changed files (ephemeral). Use them to judge semantic/behavioral requirements (e.g. documentation, logging, structure, naming conventions).",
    "Abstract/policy rules must be interpreted by inspecting the actual code changes: look for comments, JSDoc, documentation strings, annotations, or explanatory text near the changed code.",
    "For API route handlers (e.g. app/api/**/route.ts), absence of purpose documentation (JSDoc/comment explaining what the handler does) in the changed code counts as a violation of rules requiring documentation of purpose.",
    "Decide whether these commits SATISFY or VIOLATE the rule. Never invent facts that are not in the evidence.",
    "If the evidence genuinely cannot decide, return insufficient — do not guess.",
    "Respond with valid JSON ONLY, in exactly this shape and nothing else:",
    '{"verdict": "satisfied" | "violated" | "insufficient", "summary": "<one short sentence>", "commitSha": "<sha from the evidence, or omit>", "matchedFiles": ["<path from the evidence, or omit>"]}',
    "When the verdict is violated you MUST copy the commit sha (or a changed-file path) from the evidence above into commitSha or matchedFiles. Do not invent a sha. A violation without a named commit or file is rejected.",
    "Commit shas are abbreviated to their first seven characters in the evidence. Copy the abbreviation exactly as shown, or omit commitSha and name the file instead; either is accepted.",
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
    ...(diffSections.length > 0 ? ["", "## Bounded code diffs (git hunks)", ...diffSections] : []),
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
 *
 * The three failure modes are separated by code because they mean different
 * things to whoever has to fix it: `nvidia_no_json_object` and
 * `nvidia_malformed_json` mean the model answered in prose or produced broken
 * JSON, which is a prompt or model problem; `nvidia_invalid_verdict` means it
 * answered with JSON that broke the schema, which is usually a schema or
 * temperature problem. Collapsing all three into one opaque marker is what made
 * a misbehaving model indistinguishable from an outage.
 */
export function extractFoundationVerdict(raw: string): AiFoundationVerdict {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new FoundationUnavailableError("nvidia_no_json_object");
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new FoundationUnavailableError("nvidia_malformed_json");
  }
  const result = VERDICT_SCHEMA.safeParse(parsed);
  if (!result.success) throw new FoundationUnavailableError("nvidia_invalid_verdict");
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
 * The cause code for a non-OK HTTP status.
 *
 * A bare `nvidia_http_<status>` is honest but not actionable: 429, 401 and 503
 * all surface as "insufficient, model had no opinion", which is how an operator
 * ends up believing the model considered the evidence and declined. The classes
 * below are the ones with different fixes - back off, re-check the key, wait for
 * the provider - so they are named rather than left for the reader to infer.
 */
function httpFailureCode(status: number): string {
  if (status === 429) return "nvidia_rate_limited";
  if (status === 401 || status === 403) return "nvidia_auth_failed";
  if (status >= 500) return `nvidia_server_error_${status}`;
  return `nvidia_http_${status}`;
}

/**
 * Calls the NVIDIA chat-completions endpoint for a Foundation verdict.
 *
 * Every failure (network, HTTP status, timeout, malformed body) becomes a
 * FoundationUnavailableError carrying a distinct code - never a raw provider
 * error, and never a bare one. The caller degrades all of them to a plain
 * "insufficient", so this function's codes are the only record that the model
 * was unreachable; they are logged by the caller for exactly that reason.
 */
export async function requestFoundationVerdict(ctx: FoundationAiContext): Promise<AiFoundationVerdict> {
  const apiKey = ctx.apiKey.trim();
  if (!apiKey) throw new FoundationUnavailableError("nvidia_not_configured");

  const commitsForPrompt = ctx.commits.map((c) => ({
    sha: c.sha,
    message: c.message,
    files: c.files,
    ...(c.fileDiffs ? { fileDiffs: c.fileDiffs } : {}),
  }));
  const { system, user } = buildFoundationVerdictMessages(ctx.rule, commitsForPrompt);
  const baseUrl = (ctx.baseUrl ?? NVIDIA_FOUNDATION_BASE_URL_DEFAULT).replace(/\/+$/, "");
  const model = ctx.model ?? NVIDIA_FOUNDATION_MODEL_DEFAULT;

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
          temperature: 0,
          max_tokens: 400,
          stream: false,
          response_format: { type: "json_object" },
        }),
      },
      { fetchImpl: ctx.fetchImpl, timeoutMs: ctx.timeoutMs },
    );
  } catch (cause) {
    // A provider that accepted the connection and went quiet is the failure this
    // ceiling exists for, and it must not be reported as a DNS problem: the two
    // send an operator to entirely different places.
    if (cause instanceof ProviderTimeoutError) {
      throw new FoundationUnavailableError(`nvidia_timeout_after_${cause.timeoutMs}ms`, { cause });
    }
    throw new FoundationUnavailableError("nvidia_unreachable", { cause });
  }

  if (!res.ok) {
    // Do not surface status text or body content beyond the marker.
    throw new FoundationUnavailableError(httpFailureCode(res.status));
  }

  const data = (await res.json().catch(() => null)) as ChatCompletionResponse | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new FoundationUnavailableError("nvidia_empty");
  }
  return extractFoundationVerdict(content);
}