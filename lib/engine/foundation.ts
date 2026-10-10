/**
 * Foundation orchestrator (Phase 3 Foundation replacement).
 *
 * Wires the deterministic evaluators (lib/engine/foundation-evaluators.ts) to
 * the optional NVIDIA layer (lib/ai/foundation.ts), to persistence, and to the
 * resolution pass (lib/engine/foundation-resolution.ts):
 *
 *   evaluateFoundationRules -> pure evaluation (reads rules, writes nothing)
 *   scanFoundationSafely    -> repository-wide evaluation + persistence + alerts,
 *                              then the resolution pass, gated by mode
 *
 * Detection reads the repository's branches, not only the default branch's commit
 * window: `detectFoundationViolationsOnBranches` returns one result per rule for
 * the whole repository, and `evaluateFoundationRules` is still consulted for the
 * families no branch tree can decide (commit messages, and meaning).
 *
 * Result model (docs driven): satisfied | violated | insufficient.
 * Deterministic-first means a rule is only "violated" when the concrete
 * signal (changed-file path / extension / message) positively supports it;
 * "insufficient" is an honest result state, never a guessed violation. The
 * optional NVIDIA model refines only "insufficient" results and its output is
 * validated before it can influence any state.
 *
 * The AI layer is also bounded and observable, because a rule that degrades to
 * "insufficient" for any reason at all is otherwise indistinguishable from a
 * rule that genuinely could not be decided: every provider call runs under a
 * timeout, and every outcome - a considered opinion, an unreachable provider, an
 * answer that could not be attributed - is logged under `[foundation:ai]` with a
 * cause code. Identifiers and codes only, never rule text, paths or content.
 *
 * Persistence keeps a single open violation per rule (unique partial index
 * on foundation_id WHERE status='open'). Transitions:
 *   none -> violated    INSERT an open violation, email the owner (NEW);
 *   violated -> violated  update the open row's aggregate, NO email;
 *   violated -> satisfied UPDATE status to "satisfied", NO email;
 *   *     -> insufficient leave any existing open record untouched.
 *
 * The insert names the partial unique index as its conflict target, so the
 * only silently-ignored insert is a genuine invariant race (a concurrent scan
 * already opened the row) and it is reported as "already_open" rather than as
 * a clean scan. Any other conflict raises and becomes a persist-phase error.
 *
 * Evidence is a record of a detection, not a cache of the latest scan. Closing a
 * row never rewrites what was found: `commit_sha`, `evidence`, and the first
 * `summary` survive the transition to `satisfied` (docs/20 Group A step 5), and
 * a repeat breach only adds to the matched files and the commit list. Losing the
 * commit that proved a breach is what made a "fixed" violation unauditable.
 *
 * Resolution does not close rows from here. It runs afterwards, decides from
 * repository state rather than from this scan's window, and writes
 * `status = 'resolved'` with proof (docs/20 step 12). The `satisfied` transition
 * above is retained, not replaced: it is the *detection* verdict that no longer
 * breaches within the examined window, it carries no proof, and it is
 * deliberately left distinguishable from a verified resolution.
 *
 * Flag-only by contract: this module must never block the capture, sync, or
 * webhook flow that triggered it.
 */

import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  foundations,
  foundationViolationEvents,
  foundationViolations,
  projects,
  workspaces,
} from "@/lib/db/schema";
import { oneOpenViolationConflict } from "@/lib/db/foundation-violations";
import { getUserEmailById } from "@/lib/supabase/admin";
import { sendSystemAlertEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/utils/app-url";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";
import { projectHref } from "@/lib/utils/project-paths";
import {
  evaluateRuleDeterministic,
  type RuleEvidence,
  type RuleEvidenceCommit,
  type RuleResult,
  type ScannableCommit,
} from "./foundation-evaluators";
import {
  runFoundationResolutionPass,
  type ResolutionMode,
  type ShadowDecisionCounts,
} from "./foundation-resolution";
import { detectFoundationViolationsOnBranches } from "./foundation-detect-branches";
import {
  openSharedRepositoryPass,
  type SharedRepositoryPass,
} from "./foundation-shared-pass";
import {
  FoundationUnavailableError,
  isFoundationNvidiaConfigured,
  requestFoundationVerdict,
  resolveFoundationNvidiaConfig,
  resolveNamedCommit,
  selectCommitsForFoundationAi,
  type AiFoundationVerdict,
} from "@/lib/ai/foundation";

export type { ScannableCommit } from "./foundation-evaluators";

/**
 * What the resolution pass needs in order to verify repository state.
 *
 * Supplied by the caller that already holds the credentials, so this module
 * never performs a second credential lookup and never learns a workspace's
 * token. The pass itself is still mode-gated: supplying this does not switch
 * resolution on.
 */
export interface FoundationResolutionContext {
  repo: { owner: string; repo: string };
  accessToken: string;
}

export interface FoundationScanError {
  /** Phase where the scan failed: rule evaluation or persistence.
   *  Kept distinct so callers can tell a broken rule read from a
   *  violation that was detected but could not be saved. */
  phase: "evaluate" | "persist";
  /** Sanitized, credential-free description (never diff or value content). */
  message: string;
}

export interface FoundationScanResult {
  ok: boolean;
  violations: number;
  /** Present when the scan could not fully evaluate or persist. */
  error?: FoundationScanError;
  /**
   * What the resolution pass did with the violations that were already open,
   * when the caller supplied the credentials it needs.
   *
   * Absent when the caller did not supply them, or when the pass was skipped
   * (`off`, nothing open, or a failure before it could decide). `writesApplied`
   * is the number of cycles this scan actually closed, so a reader can tell a
   * clean scan from a scan that closed three stale breaches.
   */
  resolution?: {
    mode: ResolutionMode;
    ran: boolean;
    writesApplied: number;
    counts: ShadowDecisionCounts;
  };
}

/** Convert a thrown failure into a safe message. Diffs, values, and
 *  credential material are never echoed; messages are capped and joined. */

/** The shape this module needs from a Foundation row. */
type ActiveFoundationRule = { id: string; rule: string };

/**
 * Evaluate active rules against a set of commits. Pure — no writes.
 *
 * `options.rules` lets a caller that has already read the project's active rules
 * pass them in rather than have them read again. The repository-wide scan needs
 * the same rows for both of its halves, and a second identical query per capture
 * is both waste and a chance for the two halves to see different rule sets.
 */
export async function evaluateFoundationRules(
  projectId: string,
  commits: ScannableCommit[],
  options?: { ai?: boolean; rules?: ActiveFoundationRule[] },
): Promise<RuleResult[]> {
  if (commits.length === 0) return [];

  const rules =
    options?.rules ??
    (await db
      .select()
      .from(foundations)
      .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, true)))
      .orderBy(asc(foundations.createdAt)));
  if (rules.length === 0) return [];

  const useAi = options?.ai ?? isFoundationNvidiaConfigured();
  const results = await Promise.all(
    rules.map(async (rule) => {
      const base = evaluateRuleDeterministic(rule.rule, commits);
      base.foundationId = rule.id;
      // The model only ever saw commit messages and file *paths*. When a file
      // list was never fetched, the gap is invisible to it, so it would answer
      // "compliant" about files nobody read and close a real violation. An
      // evidence gap therefore stays `insufficient` and is never sent out
      // (docs/14 entry 72, docs/20 Group A step 4).
      if (useAi && base.verdict === "insufficient" && !hasUnexaminedCommits(base)) {
        return refineWithAi(base, rule.id);
      }
      return base;
    }),
  );
  return results;
}

/** True when the window could not answer the rule because a file list was never fetched. */
function hasUnexaminedCommits(result: RuleResult): boolean {
  return (result.evidence.unexaminedCommits?.length ?? 0) > 0;
}

/**
 * Let the optional model refine an insufficient result; never throws.
 *
 * Everything below the provider call is pure, and everything the provider can do
 * wrong is caught and logged. A model fault degrades this rule to the
 * deterministic `insufficient` it started as and never touches state, which is
 * the property that makes a model safe to have in the path at all.
 */
async function refineWithAi(base: RuleResult, foundationId: string): Promise<RuleResult> {
  const config = resolveFoundationNvidiaConfig();

  // The commits the prompt actually shows are the model's entire basis, so the
  // attribution check below runs against exactly that set. It used to run against
  // every commit the window held, which meant a stored verdict could claim the
  // model had seen a commit that had been truncated out of the prompt before it
  // was sent - the claim in `firstBreachCommitSha` was only true while the
  // window was shorter than the cap.
  const offered = selectCommitsForFoundationAi(base.evidence.commits);

  /**
   * The shape the prompt actually needs, narrowed rather than widened with `any`.
   *
   * `RuleEvidenceCommit` declares only sha/message/changedFiles, but a commit
   * window built from the repository carries per-file patches as well, and the
   * prompt is given them. The extra field is optional here so a commit without
   * patches still renders - the block below already skips it - which is what
   * `any` was standing in for.
   *
   * This was the only `no-explicit-any` error in the repository, and because
   * `next build` lints and no `eslint.ignoreDuringBuilds` is set, it failed every
   * deployment that pushed this branch.
   */
  type AiPromptCommit = RuleEvidenceCommit & {
    changedFileDiffs?: Record<string, string | null> | null;
  };
  const promptCommits = offered as AiPromptCommit[];

  // Read once, defensively. The log lines below run on the failure path, and a
  // diagnostic that can itself throw would turn a model fault into a failed
  // scan - which is the exact inversion this module exists to avoid.
  const model = config?.model ?? "unresolved";

  let verdict: AiFoundationVerdict;
  try {
    verdict = await requestFoundationVerdict({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
      rule: base.rule,
      commits: promptCommits.map((c) => {
        const fileDiffs: Record<string, string | null> = {};
        if (c.changedFileDiffs) {
          for (const f of c.changedFiles ?? []) {
            if (f in c.changedFileDiffs) {
              fileDiffs[f] = c.changedFileDiffs[f] ?? null;
            }
          }
        }
        return { sha: c.sha, message: c.message, files: c.changedFiles ?? [], fileDiffs };
      }),
      evaluator: base.evidence.evaluator,
    });
  } catch (cause) {
    // This is the whole point of the log line. Every one of these failures
    // produces the same verdict - a plain `insufficient` - so without a code
    // here an unreachable provider is indistinguishable from a model that read
    // the evidence and had no opinion, and Layer 2 can be silently dead for
    // weeks while every rule honestly reports "not enough signal".
    logFoundationAi(foundationId, {
      event: "provider_unavailable",
      code: cause instanceof FoundationUnavailableError ? cause.code : "ai_request_failed",
      model,
      commitsOffered: offered.length,
    });
    return base;
  }

  // A model that read the evidence and declined is an answer, not a fault, so it
  // is recorded as the considered outcome rather than as a failure.
  if (!isFoundationVerdict(verdict)) {
    // The wrapper validates its own output or throws, so a response that reaches
    // here malformed is a defect in this module rather than a provider fault. It
    // is logged as one, and the rule keeps the deterministic answer - the scan
    // still must not fail over a model that cannot be understood.
    logFoundationAi(foundationId, {
      event: "ai_response_unusable",
      model,
      commitsOffered: offered.length,
    });
    return base;
  }
  if (verdict.verdict === "insufficient") {
    logFoundationAi(foundationId, {
      event: "model_insufficient",
      model,
      commitsOffered: offered.length,
    });
    return base;
  }

  // The prompt abbreviates every sha to seven characters, so the identifier the
  // model returns is resolved back to a full sha among the commits it was shown.
  // Comparing it for exact equality - which is what this did - rejected a model
  // that followed the instruction perfectly, every time.
  const anchor = resolveNamedCommit(
    offered.map((c) => c.sha),
    verdict.commitSha,
  );
  // Only paths that exist in the offered evidence are recorded as matched.
  const named = (verdict.matchedFiles ?? []).filter((file) =>
    offered.some((c) => c.changedFiles.includes(file)),
  );

  if (verdict.verdict === "violated" && !anchor && named.length === 0) {
    logFoundationAi(foundationId, {
      event: "attribution_refused",
      reason: "named_no_offered_commit_or_file",
      model,
      commitsOffered: offered.length,
    });
    return base;
  }

  return {
    ...base,
    foundationId,
    verdict: verdict.verdict,
    method: "ai",
    summary: verdict.summary,
    evidence: attributableEvidence(base, verdict, offered, anchor, named),
  };
}

/**
 * Whether the wrapper handed back something that can be read as a verdict.
 *
 * `requestFoundationVerdict` returns a validated `AiFoundationVerdict` or throws,
 * so this is not a check on the model - it is the boundary that keeps a defect on
 * either side of it from turning an unreadable response into a failed scan.
 */
function isFoundationVerdict(value: unknown): value is AiFoundationVerdict {
  return (
    typeof value === "object" &&
    value !== null &&
    "verdict" in value &&
    typeof (value as AiFoundationVerdict).verdict === "string" &&
    "summary" in value &&
    typeof (value as AiFoundationVerdict).summary === "string"
  );
}

/**
 * Record what the model did, or failed to do.
 *
 * Every path through the AI layer ends in the same verdict, so without this the
 * layer is unobservable: a configured key, a revoked key, a rate limit, a hung
 * socket and a model with a genuine opinion all look identical from the row.
 *
 * The Foundation row's `id`, the model, the cause code and the counts, because
 * those are what is needed to act. No rule text, no file paths, no prompt and no
 * provider response - the same privacy contract the undecided-rule lines in
 * `foundation-detect-branches.ts` keep. The model id is included because it is
 * the one setting a wrong answer is usually explained by, and it is not a
 * secret.
 */
function logFoundationAi(foundationId: string, line: Record<string, unknown>): void {
  console.warn("[foundation:ai]", JSON.stringify({ foundationId, ...line }));
}

/**
 * Evidence for an AI verdict, rebuilt so the stored record is self-consistent.
 *
 * `method: "ai"` alone was not enough: the evidence kept whatever the
 * deterministic pass had left behind, which on an undecided result is
 * `matchedFiles: []` and `commitSha: ""`. A violation persisted that way had no
 * anchor, no files, and a summary that credited a model rather than a commit.
 * The basis is therefore derived from the commits the model actually saw, and
 * only paths that exist in those commits are recorded as matched.
 *
 * `offered` is the set that was sent, `anchorSha` the resolved commit, and
 * `named` the paths that survived the check against that same set.
 */
function attributableEvidence(
  base: RuleResult,
  verdict: AiFoundationVerdict,
  offered: RuleEvidenceCommit[],
  anchorSha: string | null,
  named: string[],
): RuleEvidence {
  // A satisfied verdict has no motivating evidence, exactly as on the
  // deterministic path: reporting the undecided window here would make a
  // clean result look like a detected one to anything reading `evidence`.
  if (verdict.verdict !== "violated") {
    return {
      ...base.evidence,
      commits: [],
      matchedFiles: [],
      commitSha: "",
      firstBreachCommitSha: null,
    };
  }

  // The commit anchor is what an auditor reads, so it is never left empty for a
  // stored violation: fall back to the offered commit that carries a file the
  // model named. Naming the commit is what makes the row attributable, so its
  // files are the supporting set.
  const commitSha =
    anchorSha ?? offered.find((c) => c.changedFiles.some((f) => named.includes(f)))?.sha ?? "";
  const anchor = offered.find((c) => c.sha === commitSha) ?? null;
  const matchedFiles = [
    ...new Set([...(anchor ? anchor.changedFiles : []), ...named]),
  ].filter(Boolean);

  return {
    ...base.evidence,
    commits: anchor ? [anchor] : [],
    matchedFiles,
    commitSha,
    // The deterministic pass already established which examined commit *added* a
    // path, and that is the anchor the ancestry floor needs. It survives only if
    // the model was actually shown that commit: an anchor outside the offered
    // evidence is a commit this verdict cannot be traced to, which is the
    // unattributable case the caller refuses outright.
    firstBreachCommitSha:
      base.evidence.firstBreachCommitSha &&
      offered.some((c) => c.sha === base.evidence.firstBreachCommitSha)
        ? base.evidence.firstBreachCommitSha
        : null,
  };
}

/**
 * Flag-only evaluation + persistence. Foundation scanning must never block
 * the capture, sync, or webhook flow that triggered it. Failures are still
 * reported honestly: an evaluation failure and a persistence failure are
 * kept distinct, and a violation that was detected but could not be saved is
 * never repackaged as a clean scan (docs/14 #67).
 *
 * ## Detection is repository-wide, and so is resolution
 *
 * Both halves of Foundation now read the same thing: every branch the project
 * currently has. Detection used to walk only the default branch's commit window,
 * which meant a breach that lived only on an unmerged branch could not be opened
 * at all - and resolution, correctly refusing to close a violation it could not
 * see fixed, would then leave that project permanently parked. The two halves
 * disagreed about what "the repository" is, and both reported success.
 *
 * So this function opens **one** repository pass
 * (`foundation-shared-pass.ts`), hands it to the detection pass and to the
 * resolution pass, and the two halves read the same branch states. One moment, one
 * view, both halves - and one default-branch resolve and one branch listing per
 * capture, not two.
 *
 * The commit window is still read, and still decides the families no branch tree
 * can decide - commit-message rules and semantic rules judged by the optional
 * model. Those genuinely are properties of history and meaning, not of any
 * branch's file list. What the window no longer does is stand in for the
 * repository.
 *
 * ## One rule, one cycle
 *
 * Repository-wide detection produces one `RuleResult` per *rule*, never one per
 * branch, per file, or per commit, so the one-open-violation-per-rule invariant
 * and the cycle numbering are untouched by this change. The branches a breach
 * lives on are recorded as evidence on that single row.
 *
 * The pass is deliberately last and deliberately non-fatal. A resolution that
 * fails must not turn a scan that correctly detected a breach into a reported
 * failure, because the detected violation is real either way and the operator
 * needs to see it.
 */
export async function scanFoundationSafely(
  projectId: string,
  commits: ScannableCommit[],
  snapshotId?: string,
  resolution?: FoundationResolutionContext,
): Promise<FoundationScanResult> {
  // An empty commit window used to be fatal here, because the window was the only
  // thing detection could read. It is no longer: repository-wide detection reads
  // branch trees, not commits, so a project whose commits could not be listed can
  // still be evaluated - and a project with no repository read at all (no
  // credentials, or no active rules) must still refuse to report "0 violations",
  // which is the exact false-clean claim this module exists to prevent.
  const repositoryAvailable = resolution !== undefined;

  // Nothing to read at all: no repository and no commits. Reported as an
  // incomplete evaluation without querying for rules, because there is no signal
  // to evaluate them against and an empty answer here would be indistinguishable
  // from "no rules configured".
  if (!repositoryAvailable && commits.length === 0) {
    return {
      ok: false,
      violations: 0,
      error: {
        phase: "evaluate",
        message: "no commits were available to evaluate Foundation rules",
      },
    };
  }

  // The evaluation phase is contained as a whole: a rule read that throws is a
  // reported evaluate-phase error, never a thrown scan and never a clean result.
  let results: RuleResult[];
  let sharedPass: SharedRepositoryPass | null = null;
  try {
    // The active rules are read once here and handed to both halves, so the
    // repository pass and the commit window cannot disagree about which rules are
    // in force, and the project is not queried twice per capture for them.
    const rules = await activeRules(projectId);

    // One pass for the capture. Both halves read this reader, so the default branch
    // is resolved and the branches listed once, and a branch that was deleted
    // between detection and resolution cannot make the second half describe a
    // repository the first half never saw.
    //
    // Opened only when there are rules to detect: with none, detection has nothing
    // to do and a pass would spend GitHub requests to decide that.
    if (repositoryAvailable && rules.length > 0) {
      sharedPass = await openSharedRepositoryPass({
        accessToken: resolution.accessToken,
        repo: resolution.repo,
        ruleCount: rules.length,
      });
    }

    // `null` from the repository pass means the repository could not be read at
    // all, which is different from "read it and found nothing". That distinction
    // is what keeps a GitHub failure from being reported as a clean scan, so it
    // is carried as its own value rather than collapsed into an empty array.
    const repositoryResults = repositoryAvailable
      ? await detectRepositoryWide(projectId, rules, resolution, sharedPass)
      : null;

    if (repositoryResults === null) {
      results = await evaluateCommitWindow(projectId, commits, rules);
    } else {
      // The window is still consulted for whatever the repository could not
      // decide, and only then: a rule set the repository fully answered does not
      // pay for a commit evaluation it will not use.
      const undecided = repositoryResults.some((result) => result.verdict === "insufficient");
      results =
        undecided && commits.length > 0
          ? await mergeRepositoryAndWindow(repositoryResults, projectId, commits, rules)
          : repositoryResults;
    }

    // Nothing was decided at all. This is genuinely ambiguous - a project with no
    // active rules looks exactly like a project whose rules were never reached -
    // and the two must not be reported the same way, because "no violations" here
    // would be read as "no breach found". So an empty result with no window to
    // fall back on is reported as an incomplete evaluation. With commits in hand
    // an empty result does mean no rules are configured, which is a real answer.
    if (results.length === 0 && commits.length === 0) {
      return {
        ok: false,
        violations: 0,
        error: {
          phase: "evaluate",
          message: repositoryAvailable
            ? "no commits were available and the repository could not be read to evaluate Foundation rules"
            : "no commits were available to evaluate Foundation rules",
        },
      };
    }
  } catch (error) {
    return {
      ok: false,
      violations: 0,
      error: {
        phase: "evaluate",
        message: safeFailureMessage(error, "unknown Foundation failure"),
      },
    };
  }

  let newlyViolated = 0;
  const breachedRules: string[] = [];
  let persistError: FoundationScanError | null = null;

  for (const result of results) {
    try {
      const wrote = await persistResult(projectId, result, snapshotId);
      if (wrote === "new") {
        newlyViolated += 1;
        breachedRules.push(result.rule);
      }
    } catch (error) {
      // Surface the first persistence failure instead of collapsing the whole
      // scan into a misleading "0 violations". Remaining rules still persist.
      persistError ??= { phase: "persist", message: safeFailureMessage(error, "unknown Foundation failure") };
    }
  }

  if (newlyViolated > 0) {
    await notifyOwnerOfNewViolations(projectId, breachedRules);
  }

  const resolutionResult = await runResolutionIfConfigured(
    projectId,
    snapshotId ?? null,
    resolution,
    sharedPass,
  );

  if (persistError) {
    return { ok: false, violations: newlyViolated, error: persistError, ...resolutionResult };
  }
  return { ok: true, violations: newlyViolated, ...resolutionResult };
}

/**
 * Run the repository-wide detection pass over every branch the project has.
 *
 * Returns `null` only when the pass could not be established at all (the
 * repository's default branch could not be resolved), which the caller treats as
 * "fall back to the window, and say so". Every other failure - an unreadable
 * branch, a partial listing, a rate limit - comes back as per-rule `insufficient`
 * verdicts, which is the honest outcome and never a clean scan.
 *
 * Never throws: the detection pass contains its own failures so a GitHub problem
 * cannot fail a capture.
 */
async function detectRepositoryWide(
  projectId: string,
  rules: ActiveFoundationRule[],
  context: FoundationResolutionContext,
  shared: SharedRepositoryPass | null,
): Promise<RuleResult[] | null> {
  if (!shared) return null;
  try {
    const outcome = await detectFoundationViolationsOnBranches({
      accessToken: context.accessToken,
      repo: context.repo,
      projectId,
      rules,
      reader: shared.reader,
    });
    if (!outcome.established) return null;

    // The repository pass's own verdicts, unmerged. Merging is the caller's job
    // and happens exactly once: this used to merge here as well, so a repository
    // pass that left anything undecided paid for two commit-window evaluations,
    // the second over the first merge's output. The second evaluation could reach
    // a different verdict than the first (the model is consulted for `insufficient`
    // rules), so the merge result depended on which half answered last - an
    // unstable outcome produced by duplicated work.
    return outcome.results;
  } catch (error) {
    // Contained. A detection defect must not become a failed capture, and it must
    // certainly not become a clean scan.
    console.warn("[foundation:detect]", safeFailureMessage(error, "unknown detection failure"));
    return null;
  }
}

/**
 * Combine the repository-wide verdict with the commit-window verdict, per rule.
 *
 * The precedence is one-directional and it is the whole safety argument:
 *
 * - **any violation, from either source, is a violation.** A breach on a feature
 *   branch (repository) and a breach visible in history (window) are both real,
 *   and neither source is allowed to talk the other out of it.
 * - **a clean result needs both halves.** `satisfied` is only reachable when the
 *   repository was fully read *and* the window did not flag the rule. This is
 *   what stops an unreadable branch from looking like a compliant repository.
 * - **anything undecided stays undecided.** `insufficient` wins over `satisfied`,
 *   so a rule one source could not judge is never recorded as clean.
 */
async function mergeRepositoryAndWindow(
  repositoryResults: RuleResult[],
  projectId: string,
  commits: ScannableCommit[],
  rules: ActiveFoundationRule[],
): Promise<RuleResult[]> {
  // The caller only reaches this when the repository pass left something
  // undecided, so the window is evaluated here rather than eagerly: a rule set the
  // repository fully answered does not pay for a commit evaluation it will not
  // use.
  const windowResults = await evaluateCommitWindow(projectId, commits, rules);

  const windowByRule = new Map(windowResults.map((result) => [result.foundationId, result]));
  return repositoryResults.map((result) => {
    const fromWindow = windowByRule.get(result.foundationId);
    if (!fromWindow) return result;

    const violated = [result, fromWindow].find((candidate) => candidate.verdict === "violated");
    if (violated) {
      // Record the other source's supporting paths too, so the row explains
      // itself across both views rather than naming only one of them.
      const matchedFiles = [...new Set([...result.evidence.matchedFiles, ...fromWindow.evidence.matchedFiles])];
      return {
        ...violated,
        evidence: {
          ...violated.evidence,
          matchedFiles,
          commits: [...violated.evidence.commits, ...fromWindow.evidence.commits].filter(
            (commit, index, all) => all.findIndex((c) => c.sha === commit.sha) === index,
          ),
        },
      };
    }

    const undecided = [result, fromWindow].find((candidate) => candidate.verdict === "insufficient");
    if (undecided) return undecided;

    // Both halves agree the rule holds.
    return result;
  });
}

/** The project's active Foundation rules, oldest first, as the evaluator reads them. */
async function activeRules(projectId: string): Promise<{ id: string; rule: string }[]> {
  return db
    .select({ id: foundations.id, rule: foundations.rule })
    .from(foundations)
    .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, true)))
    .orderBy(asc(foundations.createdAt));
}

/** Evaluate the active rules against the commit window. Never returns a throw. */
async function evaluateCommitWindow(
  projectId: string,
  commits: ScannableCommit[],
  rules?: ActiveFoundationRule[],
): Promise<RuleResult[]> {
  if (commits.length === 0) return [];
  return evaluateFoundationRules(projectId, commits, { ai: true, ...(rules ? { rules } : {}) });
}

/**
 * Run the resolution pass after a scan, if the caller supplied what it needs.
 *
 * Every failure mode here resolves to "no resolution result reported" rather
 * than to a thrown error, because the scan's own result must survive a
 * resolution pass that could not run. That is not the same as reporting a clean
 * resolution: the field is simply absent, which a reader cannot mistake for
 * "nothing was open".
 */
async function runResolutionIfConfigured(
  projectId: string,
  snapshotId: string | null,
  context: FoundationResolutionContext | undefined,
  shared: SharedRepositoryPass | null,
): Promise<{ resolution?: FoundationScanResult["resolution"] }> {
  if (!context) return {};
  try {
    const pass = await runFoundationResolutionPass({
      projectId,
      repo: context.repo,
      accessToken: context.accessToken,
      triggerSnapshotId: snapshotId,
      // The same reader detection just read. `null` when the capture had no pass to
      // share, and the pass then opens one of its own rather than being skipped.
      reader: shared?.reader ?? null,
    });
    if (!pass.ran) return {};
    return {
      resolution: {
        mode: pass.mode,
        ran: true,
        writesApplied: pass.writesApplied,
        counts: pass.counts,
      },
    };
  } catch {
    // The pass documents that it reports its own failures, so a throw here is a
    // defect. It is contained here regardless: a resolution defect must not
    // fail a capture.
    return {};
  }
}

/**
 * Union of a stored evidence record with a fresh one.
 *
 * The first detection is the authoritative record and is never rewritten: its
 * `commitSha`, `evaluator`, and `summary` are what a reader needs to see which
 * commit proved the breach. Later breaches of the same rule only widen the
 * supporting set (commits by sha, matched files) so the row stays a complete
 * picture rather than a snapshot of whichever window ran last.
 */
function mergeEvidence(stored: unknown, fresh: RuleEvidence): Record<string, unknown> {
  const previous = (stored ?? {}) as Partial<RuleEvidence>;
  const commits = [...(previous.commits ?? []), ...fresh.commits].filter(
    (c, idx, all) => all.findIndex((o) => o.sha === c.sha) === idx,
  );
  return {
    ...previous,
    ...fresh,
    evaluator: previous.evaluator ?? fresh.evaluator,
    summary: previous.summary ?? fresh.summary,
    commitSha: previous.commitSha || fresh.commitSha,
    // The detection anchor, held exactly like `commitSha` above. The fresh
    // evidence carries the anchor of *this* window, and spreading it in left the
    // stored evidence naming a different commit from the `first_commit_sha` the
    // row was opened with - two anchors on one row, with the JSON claiming a
    // commit the column had never accepted. A row opened without a determinable
    // anchor keeps none rather than acquiring one later, so the evidence and the
    // column never disagree in either direction.
    firstBreachCommitSha: previous.firstBreachCommitSha ?? null,
    commits,
    matchedFiles: [...new Set([...(previous.matchedFiles ?? []), ...fresh.matchedFiles])],
    // The gap record is a union too: a row that was opened on an examined commit
    // must still remember which later commits could not be read.
    unexaminedCommits: [...new Set([...(previous.unexaminedCommits ?? []), ...(fresh.unexaminedCommits ?? [])])],
  };
}

/** Apply the rule result to the violations table. Returns how it landed. */
async function persistResult(
  projectId: string,
  result: RuleResult,
  snapshotId?: string,
): Promise<"new" | "updated" | "closed" | "none" | "already_open"> {
  const row = result.evidence;

  if (result.verdict === "insufficient") return "none";

  const open = await findOpenViolation(projectId, result.foundationId);

  if (result.verdict === "violated") {
    if (open) {
      // Repeat breach of an already-open rule: keep the one row (the unique
      // index forbids a second) and widen it. `commit_sha` is deliberately not
      // in this update - it must keep naming the commit that opened the row.
      // `first_commit_sha` is likewise absent, and not by omission: the
      // detection anchor is written once and never moves (docs/20 §11.2), so a
      // later, better-evidenced scan must not silently re-anchor a cycle.
      const storedFiles = Array.isArray(open.matchedFiles) ? (open.matchedFiles as string[]) : [];
      const matchedFiles = [...new Set([...storedFiles, ...row.matchedFiles])];
      await db
        .update(foundationViolations)
        .set({
          snapshotId: snapshotId ?? open.snapshotId,
          summary: result.summary,
          method: result.method,
          matchedFiles: matchedFiles.length > 0 ? matchedFiles : null,
          evidence: mergeEvidence(open.evidence, row),
          updatedAt: new Date(),
        })
        .where(eq(foundationViolations.id, open.id));
      return "updated";
    }
    // The insert names the partial unique index as its conflict target, so the
    // only silently-ignored insert is a genuine invariant race (a concurrent scan
    // already opened the row) and it is reported as "already_open" rather than as
    // a clean scan. Any other conflict raises and becomes a persist-phase error.
    //
    // Step 13 wraps it in a transaction with the two lifecycle events, so a
    // breach that opened without saying so cannot happen. Before this, an alert
    // appeared with no record of when it was detected, and a reopened rule looked
    // identical to one that had never been in breach.
    const landed = await db.transaction(async (tx) => {
      const cycle = await nextCycleNumber(projectId, result.foundationId, tx);
      const inserted = await tx
        .insert(foundationViolations)
        .values({
          projectId,
          foundationId: result.foundationId,
          snapshotId: snapshotId ?? null,
          // The detection snapshot, fixed for the life of this cycle. It is a
          // separate column from `snapshotId` because that one tracks the latest
          // scan and drifts away from the breach, which is why it cannot serve as
          // the detection anchor (docs/20 D10). Migration 0009 backfilled it from
          // `snapshot_id` for the rows that existed then, which is exactly what hid
          // the missing writer: every old row looked populated while no code path
          // ever set it for a new one (docs/14 entry 82.2).
          detectionSnapshotId: snapshotId ?? null,
          // This row *is* a new breach cycle: the previous one was closed, and a
          // reopen must not rewrite it. The number is counted per rule from 1.
          // Unlike the columns above, `cycle` had no backfill, so it took its
          // default of 1 on every row and two distinct breaches of one rule were
          // indistinguishable in the shadow record's `cycle` field
          // (docs/14 entry 82.1).
          cycle,
          commitSha: row.commitSha,
          // The detection anchor, as documented: the commit that first breached
          // the rule. It used to be left unset, so every violation created after
          // migration 0009 had a null anchor and the resolution pass's ancestry
          // floor refused it as "no recorded detection commit", permanently and
          // invisibly (docs/14 entry 80.3). `null` now means only that the
          // examined window could not establish it.
          firstCommitSha: row.firstBreachCommitSha ?? null,
          rule: result.rule,
          status: "open",
          verdict: "violated",
          method: result.method,
          summary: result.summary,
          evidence: (row as unknown as object) ?? null,
          matchedFiles: row.matchedFiles.length > 0 ? row.matchedFiles : null,
        })
        .onConflictDoNothing(oneOpenViolationConflict)
        .returning({ id: foundationViolations.id });
      if (inserted.length === 0) return null;

      // A cycle above 1 means this rule was in breach before and that cycle is
      // closed, which is precisely the reopen the lifecycle diagram names. Both
      // events land on the *new* row, so reading one cycle's history tells the
      // whole story of that cycle without a join back to a row that has since
      // been superseded.
      if (cycle > 1) {
        await tx.insert(foundationViolationEvents).values({
          violationId: inserted[0].id,
          projectId,
          cycle,
          event: "reopened",
          commitSha: row.commitSha,
          method: result.method,
          evidence: null,
          note: "The rule was breached again after an earlier cycle was closed.",
        });
      }
      await tx.insert(foundationViolationEvents).values({
        violationId: inserted[0].id,
        projectId,
        cycle,
        event: "detected",
        commitSha: row.commitSha,
        method: result.method,
        // The detection record itself, which is what the event is announcing.
        // Paths and commit shas only; no file content ever reaches this table.
        evidence: (row as unknown as object) ?? null,
        note: result.summary ?? "The rule was breached.",
      });
      return inserted[0].id;
    });
    return landed === null ? "already_open" : "new";
  }

  // satisfied
  if (open) {
    // Only the status and the "when" change. The evidence, the matched files,
    // and the commit that proved the breach stay on the row: a satisfied
    // violation that lost its evidence could never be audited, and this is
    // where `commit_sha` used to be overwritten with an empty string.
    await db
      .update(foundationViolations)
      .set({ status: "satisfied", verdict: "satisfied", updatedAt: new Date() })
      .where(eq(foundationViolations.id, open.id));
    return "closed";
  }
  return "none";
}

/**
 * The next breach-cycle number for one rule.
 *
 * One row is one breach cycle, counted per rule from 1, and a reopen starts a
 * *new* row rather than rewriting the closed one so the previous cycle's evidence
 * and resolution proof stay readable. The number is read from the highest
 * existing cycle rather than counted in memory, so a row that predates this
 * write cannot renumber itself, and a concurrent scan that already claimed a
 * number is caught by the one-open index instead of silently colliding.
 */
async function nextCycleNumber(
  projectId: string,
  foundationId: string,
  // The caller's transaction, so the number is read from the same snapshot of the
  // table the insert lands in rather than from a read that could have been
  // overtaken between the two statements.
  tx: Pick<typeof db, "select"> = db,
): Promise<number> {
  const rows = await tx
    .select({ cycle: foundationViolations.cycle })
    .from(foundationViolations)
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.foundationId, foundationId),
      ),
    )
    .orderBy(desc(foundationViolations.cycle))
    .limit(1);
  return (rows[0]?.cycle ?? 0) + 1;
}

async function findOpenViolation(projectId: string, foundationId: string) {
  const rows = await db
    .select({
      id: foundationViolations.id,
      evidence: foundationViolations.evidence,
      matchedFiles: foundationViolations.matchedFiles,
      snapshotId: foundationViolations.snapshotId,
    })
    .from(foundationViolations)
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.foundationId, foundationId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Email the workspace owner only for genuinely new violations; never throws. */
async function notifyOwnerOfNewViolations(projectId: string, breachedRules: string[]) {
  try {
    const [project] = await db
      .select({ workspaceId: projects.workspaceId, name: projects.name })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!project) return;
    const [workspace] = await db
      .select({ ownerId: workspaces.ownerId })
      .from(workspaces)
      .where(eq(workspaces.id, project.workspaceId));
    if (!workspace) return;
    const email = await getUserEmailById(workspace.ownerId);
    if (!email) return;

    const rulesText = breachedRules.map((r) => `"${r}"`).join(", ");
    await sendSystemAlertEmail({
      to: email,
      title: "Foundation rule violated",
      summary:
        `${breachedRules.length} new Foundation violation${breachedRules.length === 1 ? "" : "s"} ` +
        `detected for project "${project.name}". Recent commits breach the rule${breachedRules.length === 1 ? "" : "s"} ` +
        `${rulesText}. Review the committed changes so drift is caught before it compounds.`,
      actionUrl: `${getAppUrl()}${projectHref(projectId, "drift/foundation-violations")}`,
      actionLabel: "Review violations",
    });
  } catch {
    // Alerting is best-effort and must never affect the scan result.
  }
}