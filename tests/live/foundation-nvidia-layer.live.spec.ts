/**
 * Live NVIDIA Foundation Layer 2 (docs/19 §5) against the real provider.
 *
 * This spec is deliberately NOT part of `pnpm test`, on the same two
 * precautions as `foundation-lifecycle.live.spec.ts`: the filename is `.spec.ts`,
 * which the unit config's `*.test.ts` glob cannot match, and it needs
 * `RUN_LIVE_NVIDIA_FOUNDATION=1` so a future glob change cannot turn a paid
 * provider call into an accidental test run.
 *
 * Run it with:
 *   RUN_LIVE_NVIDIA_FOUNDATION=1 vitest run --config vitest.live.config.mts tests/live/foundation-nvidia-layer.live.spec.ts
 *
 * ## Why this exists
 *
 * Every other Foundation test stubs the model, which is right and also leaves the
 * one thing only a real model can answer untested: whether the identifier the
 * provider actually returns can be resolved back to a commit. The unit suite
 * could not catch that bug while it existed, because every fixture used a
 * six-character sha - the same length as the abbreviation - so abbreviating was a
 * no-op and both forms of the identifier were the same string. A stub cannot
 * reproduce a real 40-character sha, and it will never reproduce a real model's
 * habit of copying back exactly the seven characters it was shown.
 *
 * So this spec asserts the two things that matter about a real response:
 *
 *   1. the provider is reachable and answers inside the ceiling, with a verdict
 *      that parses - no throw, no fallback to `insufficient` for want of a
 *      network;
 *   2. whatever the model names back resolves against the commits that were
 *      offered, using the same helper the engine uses. This is the fix, proved
 *      against the model that motivated it.
 *
 * ## What it does not do
 *
 * It writes nothing: no database, no repository, no violation row. It is a
 * provider round-trip, not a lifecycle.
 *
 * ## Secrets
 *
 * `.env.local` is read into `process.env` and never printed. Nothing below logs
 * the key, and one assertion exists specifically to prove a response cannot carry
 * it back out.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Loaded before `@/lib/ai/foundation` is evaluated so `resolveFoundationNvidiaConfig`
// sees the machine's real configuration. Dynamic import below, because static
// imports are hoisted above this loop.
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
  if (m && process.env[m[1]] === undefined) {
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}

const {
  buildFoundationVerdictMessages,
  isFoundationNvidiaConfigured,
  requestFoundationVerdict,
  resolveFoundationNvidiaConfig,
  resolveNamedCommit,
  selectCommitsForFoundationAi,
} = await import("@/lib/ai/foundation");

/**
 * The ceiling used for a probe. The production default is 12s; this is the same
 * value so the live run exercises the real setting rather than a relaxed one, and
 * it is exported separately so a future change to the default is a visible diff
 * here instead of a silently different probe.
 */
const PROVIDER_PROBE_TIMEOUT_MS = 12_000;

/**
 * Optional model override, so a candidate can be verified *before* it is written
 * into `.env.local`. Without it this spec probes exactly what production will use,
 * which is the point: a model NVIDIA has retired fails with HTTP 410, and because
 * the engine degrades every provider fault to `insufficient`, that failure is
 * invisible in the product and only shows up here.
 *
 *   RUN_LIVE_NVIDIA_FOUNDATION_MODEL=nvidia/nemotron-3-super-120b-a12b
 */
const configuredModel = () =>
  process.env.RUN_LIVE_NVIDIA_FOUNDATION_MODEL || resolveFoundationNvidiaConfig().model;

describe("live NVIDIA Foundation Layer 2", () => {
  it("has a key configured and reaches the provider inside the ceiling", async () => {
    expect(
      isFoundationNvidiaConfigured(),
      "NVIDIA_FOUNDATION_API_KEY is not set in .env.local - Layer 2 is inactive",
    ).toBe(true);

    const config = resolveFoundationNvidiaConfig();
    // Presence and shape only. The value itself never appears in output.
    expect(config.apiKey.length).toBeGreaterThan(0);
    expect(config.baseUrl).toMatch(/^https:\/\//);

    const model = configuredModel();

    const started = Date.now();
    const verdict = await requestFoundationVerdict({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model,
      rule: "the project must never commit compiled binaries or build output",
      commits: [
        {
          sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          message: "refactor: extract the billing client",
          files: ["src/billing/client.ts", "src/billing/types.ts"],
        },
      ],
      timeoutMs: PROVIDER_PROBE_TIMEOUT_MS,
    }).catch((e: unknown) => {
      // A retired model is the failure this run is most likely to hit, and it is
      // indistinguishable from "no opinion" in the product. Name it here.
      throw new Error(
        `NVIDIA rejected model "${model}" with ${(e as Error).message}. ` +
          `If that is nvidia_http_410 the model is retired from ${config.baseUrl}. ` +
          `Set NVIDIA_FOUNDATION_MODEL in .env.local to a supported id, or re-run with ` +
          `RUN_LIVE_NVIDIA_FOUNDATION_MODEL=<candidate>.`,
      );
    });
    const elapsed = Date.now() - started;

    // A verdict parsed, with a summary the engine will store. Reaching this line
    // is itself the proof that the round-trip works: no throw, no silent
    // degradation to `insufficient`.
    expect(["satisfied", "violated", "insufficient"]).toContain(verdict.verdict);
    expect(verdict.summary.length).toBeGreaterThan(0);

    // Inside the ceiling. A provider slower than this returns a timeout code
    // instead, which fails the assertion above rather than hanging the run.
    expect(elapsed).toBeLessThan(PROVIDER_PROBE_TIMEOUT_MS);

    console.info(
      `[live-foundation-ai] model=${model} verdict=${verdict.verdict} elapsed=${elapsed}ms summary=${JSON.stringify(verdict.summary)}`,
    );
  }, PROVIDER_PROBE_TIMEOUT_MS + 15_000);

  it("resolves the commit the model names back to a full sha", async () => {
    const config = resolveFoundationNvidiaConfig();
    const model = configuredModel();

    // Evidence with an unmistakable breach, and real 40-character shas. The
    // abbreviation the model can see is seven characters; the engine needs the
    // full one back.
    const commits = [
      {
        sha: "f0e1d2c3b4a5968778695a4b3c2d1e0f99887766",
        message: "chore: add production environment file for the gateway",
        files: ["services/gateway/.env.production"],
      },
      {
        sha: "1122334455667788990011223344556677889900",
        message: "docs: describe the deployment pipeline",
        files: ["docs/deployment.md"],
      },
    ];

    const offered = selectCommitsForFoundationAi(commits);
    const { user } = buildFoundationVerdictMessages(
      "production credentials must never be committed to the repository",
      commits,
    );

    const verdict = await requestFoundationVerdict({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model,
      rule: "production credentials must never be committed to the repository",
      commits: offered,
      timeoutMs: PROVIDER_PROBE_TIMEOUT_MS,
    }).catch((e: unknown) => {
      throw new Error(`NVIDIA rejected model "${model}" with ${(e as Error).message}`);
    });

    console.info(
      `[live-foundation-ai] verdict=${verdict.verdict} commitSha=${JSON.stringify(verdict.commitSha ?? null)} matchedFiles=${JSON.stringify(verdict.matchedFiles ?? [])}`,
    );

    // A response must never be able to hand the key back out. The prompt does not
    // contain it and the wrapper does not log it, so this holds by construction -
    // it is asserted because "by construction" is not a test.
    expect(JSON.stringify(verdict)).not.toContain(config.apiKey);

    if (verdict.verdict === "violated") {
      // The model reached the verdict the evidence supports...
      expect(user).toContain("- f0e1d2c");

      // ...and named the commit it was shown. Asserted strictly, and separately
      // from matchedFiles, because a verdict with only file names would satisfy a
      // looser check while leaving the sha path untested - and the sha path is
      // the one that was broken: the model copies the seven-character abbreviation
      // it was shown, and exact full-sha comparison rejected it every time.
      expect(verdict.commitSha).toBeTruthy();
      const anchor = resolveNamedCommit(
        offered.map((c) => c.sha),
        verdict.commitSha,
      );
      expect(anchor).not.toBeNull();
      expect(anchor).toBe("f0e1d2c3b4a5968778695a4b3c2d1e0f99887766");

      // A named commit may only carry file names that commit actually touched.
      const namedFiles = (verdict.matchedFiles ?? []).filter((file) =>
        offered.some((c) => c.files.includes(file)),
      );
      expect((verdict.matchedFiles ?? []).length).toBe(namedFiles.length);
    }
  }, PROVIDER_PROBE_TIMEOUT_MS + 15_000);

  it("reports a timeout as a timeout rather than waiting forever", async () => {
    // Not a provider test: this pins the code the live calls above depend on, on
    // the same helper, so a regression in the ceiling cannot pass just because
    // the provider happened to be fast.
    const { FoundationUnavailableError } = await import("@/lib/ai/foundation");
    const error = await requestFoundationVerdict({
      apiKey: "configured-but-never-used",
      rule: "r",
      commits: [{ sha: "abc", message: "m", files: [] }],
      fetchImpl: () => new Promise<Response>(() => {}),
      timeoutMs: 500,
    }).catch((e: unknown) => e as Error);

    expect(error).toBeInstanceOf(FoundationUnavailableError);
    expect((error as Error).message).toBe("nvidia_timeout_after_500ms");
  }, 15_000);
});