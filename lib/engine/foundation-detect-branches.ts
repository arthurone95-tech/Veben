import { safeFailureMessage } from "@/lib/utils/safe-failure-message";
import { resolveDefaultBranch } from "@/lib/connectors/github/current-state";
import {
  openRepositoryStatePass,
  MAX_BRANCH_STATES,
  type RepositoryStateReader,
} from "./foundation-branches";
import { openRepositoryBudget, openRepositoryContentReadPool } from "./foundation-budget";
import {
  type RuleEvidence,
  type RuleEvidenceCommit,
  type RuleResult,
  type ScannableCommit,
} from "./foundation-evaluators";

/**
 * Repository-wide Foundation *detection*.
 *
 * ## Why this module exists
 *
 * Resolution was made repository-wide first. Detection was not, and that left the
 * product in a state that was worse than either design on its own: a breach that
 * existed only on a branch nobody had merged could never be detected, because the
 * commit window the detection scan walks comes from the repository's default
 * branch. Resolution would then correctly refuse to close a violation that
 * detection had never been able to open. The two halves disagreed about what "the
 * repository" means, and the disagreement was invisible because both halves
 * reported success.
 *
 * The intended flow, and what this module supplies the middle of:
 *
 *   discover active branches -> scan those branch states -> detection
 *                            -> lifecycle -> resolution over the same state
 *
 * ## What is reused, deliberately
 *
 * There is no second connector and no second detection architecture. This calls
 * `openRepositoryStatePass` - the same branch discovery, the same bounded reads,
 * the same budget, the same predicates - that the resolution pass uses, and
 * converts its per-intent verdicts into the `RuleResult` shape
 * `persistResult` already consumes. Cycle semantics are therefore untouched by
 * construction: one rule is still one open violation, because this produces one
 * `RuleResult` per rule and never one per branch, per file, or per commit.
 *
 * Branches appear in the *evidence*, which is where they belong. A rule breached
 * on three branches is one violation with three pieces of supporting evidence,
 * not three violations.
 *
 * ## The asymmetry that makes this safe
 *
 * A breach found on any branch is a fact about the repository and is reported,
 * even when other branches could not be read. The opposite is not true: the
 * absence of a breach is only established when every branch was read, so an
 * incomplete repository yields `insufficient` for a rule nothing was found on,
 * which leaves any existing row untouched rather than closing it.
 *
 * This mirrors the resolution pass exactly. Detection and resolution now answer
 * the same question of the same repository in the same moment, which is what
 * lets the lifecycle make sense: detection opens what is there, and resolution
 * closes only what is genuinely gone.
 *
 * ## What detection still does not decide
 *
 * Families that no tree can decide - commit-message rules and semantic rules -
 * stay with the commit-window scan and the optional model. This pass reports them
 * as `insufficient` and leaves the existing verdict alone, because a rule about
 * the meaning of a commit message is not a property of any branch's file list.
 * Overwriting those verdicts here would replace real detection with a guess.
 */

/** How many branches' heads a detection pass will read. Same bound as resolution. */
export { MAX_BRANCH_STATES };

/**
 * One rule's repository-wide detection outcome.
 *
 * `rule` is the Foundation row's id, `text` its rule text. The result is the
 * ordinary `RuleResult` shape so persistence, alerting, and the lifecycle events
 * need no knowledge that detection became repository-wide.
 */
export type BranchDetectionResult = RuleResult;

export interface BranchDetectionOptions {
  accessToken: string;
  repo: { owner: string; repo: string };
  projectId: string;
  /** The project's active rules: `id` is the Foundation row, `rule` the text. */
  rules: { id: string; rule: string }[];
  /**
   * A pass the caller already opened, shared with the resolution pass that runs
   * immediately afterwards.
   *
   * When present, this module reads it instead of opening one of its own, so one
   * capture resolves the default branch and lists the branches exactly once. The
   * caller owns the budget in that case, which is what lets resolution's ancestry
   * comparisons be charged to the same allowance the branch reads came from.
   *
   * Omitted when this module is invoked on its own; it then opens its own pass,
   * exactly as resolution does when run without a shared one.
   */
  reader?: RepositoryStateReader;
  /** Forwarded to the repository pass, for tests. */
  pass?: {
    maxContentReads?: number;
    maxBranches?: number;
    sleep?: () => Promise<void>;
    now?: () => number;
  };
}

export interface BranchDetectionOutcome {
  /**
   * One result per rule, in the order given.
   *
   * Always the same length as `rules`, so a caller cannot mistake a rule that was
   * skipped for a rule that was found clean.
   */
  results: BranchDetectionResult[];
  /** False when the pass could not be established at all; `results` is then empty. */
  established: boolean;
  /** Present when the pass failed before it could decide anything. */
  error?: { phase: "detect"; message: string };
  /** Structured gaps in what the pass was able to read. Counts and codes only. */
  causes: { code: string; detail: string }[];
  /** How many branch states were read. A count, never names. */
  branchesRead: number;
}

/**
 * Detect Foundation breaches across every branch the project currently has.
 *
 * Never throws. A repository that cannot be read produces an outcome that says
 * so, and every rule in it comes back `insufficient` rather than `satisfied`.
 */
export async function detectFoundationViolationsOnBranches(
  options: BranchDetectionOptions,
): Promise<BranchDetectionOutcome> {
  if (options.rules.length === 0) {
    return { results: [], established: true, causes: [], branchesRead: 0 };
  }

  // The scan opens one pass for both halves and hands it here. Opened standalone -
  // or by a caller that could not open one - this module falls back to a pass of
  // its own, exactly as resolution does when it is run on its own.
  const reader = options.reader ?? (await openOwnPass(options));
  if (!reader) {
    // No default branch means no repository state at all, which is the one condition
    // under which nothing can be described. `established: false` routes the scan
    // back to its commit window rather than reporting a repository that was clean.
    return {
      results: [],
      established: false,
      error: {
        phase: "detect",
        message: "the repository default branch could not be resolved for detection",
      },
      causes: [],
      branchesRead: 0,
    };
  }

  const causes: { code: string; detail: string }[] = [];
  for (const cause of reader.inconclusiveCauses) {
    causes.push({ code: cause.code, detail: cause.detail });
  }

  const results: BranchDetectionResult[] = [];
  for (const rule of options.rules) {
    results.push(await detectOneRule(rule, reader));
  }

  return {
    results,
    established: true,
    causes,
    branchesRead: reader.branches.length,
  };
}

/**
 * Open a repository pass for this module alone.
 *
 * `null` when the repository's own default branch cannot be resolved, which is the
 * only condition under which no pass exists at all. Everything else - a partial
 * listing, an unreadable branch, an exhausted budget - comes back as causes on a
 * reader, because a repository that was partly read still has to be reportable.
 */
async function openOwnPass(options: BranchDetectionOptions): Promise<RepositoryStateReader | null> {
  const budget = openRepositoryBudget({
    ...(options.pass?.maxContentReads !== undefined
      ? { perBranchContentReads: options.pass.maxContentReads }
      : {}),
    perRule: options.rules.length,
  });

  let defaultBranch: string;
  try {
    defaultBranch = await resolveDefaultBranch(options.accessToken, options.repo, { budget });
  } catch (error) {
    console.warn(
      "[foundation:detect]",
      safeFailureMessage(error, "the repository default branch could not be resolved"),
    );
    return null;
  }

  return openRepositoryStatePass(
    {
      accessToken: options.accessToken,
      repo: options.repo,
      defaultBranch,
      ...(options.pass?.maxContentReads !== undefined
        ? { maxContentReads: options.pass.maxContentReads }
        : {}),
      // The content term this budget actually funded, handed to the pass so the
      // per-branch share is divided out of it. Omitting it is what let the pass's
      // readers spend up to 12x their share against a budget sized for one.
      ...(options.pass?.maxContentReads !== undefined
        ? { contentReadPool: openRepositoryContentReadPool({ perBranchContentReads: options.pass.maxContentReads }) }
        : { contentReadPool: openRepositoryContentReadPool() }),
      ...(options.pass?.maxBranches !== undefined ? { maxBranches: options.pass.maxBranches } : {}),
      ...(options.pass?.sleep ? { sleep: options.pass.sleep } : {}),
      ...(options.pass?.now ? { now: options.pass.now } : {}),
    },
    budget,
  );
}

/**
 * Decide one rule against the whole repository.
 *
 * The three outcomes are kept strictly apart:
 *
 * - `violated` on any branch -> `violated`, even if other branches were
 *   unreadable. A breach that was found is a fact, and an inaccessible branch
 *   elsewhere does not retract it.
 * - every branch read, nothing found -> `satisfied`. This is the only route to a
 *   clean result, and it requires the whole repository.
 * - anything else -> `insufficient`, which leaves an existing row alone.
 */
async function detectOneRule(
  rule: { id: string; rule: string },
  reader: RepositoryStateReader,
): Promise<BranchDetectionResult> {
  // Per branch, deliberately, and not the reader's merged verdict. The merge is
  // weakest-wins so that resolution can refuse to close while part of the
  // repository is unread; applied to detection it would swallow a breach that was
  // actually found behind an unreadable branch, which is the defect this work
  // exists to fix.
  const perBranch = await reader.evaluateEachBranch(rule.rule);
  const branches = describeBranches(reader);

  if (perBranch.length === 0) {
    // The listing never produced a branch to read. There is no signal at all,
    // and nothing can be claimed about a repository that was never listed.
    logUndecidedRule(rule.id, reader, "branch_list_unreadable", null);
    return inconclusiveResult(rule, branches, {
      summary: "The repository's branches could not be listed, so no branch could be evaluated.",
      unknownBecause: "branch_list_unreadable",
    });
  }

  // A branch's own reader may not have been ready - a truncated tree, a rate
  // limit, a ref it could not resolve. Those branches are recorded as unknown
  // rather than as clean.
  const evaluations = perBranch.flatMap((entry) => entry.evaluations);
  const breached = evaluations.filter((evaluation) => evaluation.verdict === "violated");
  const unknown = evaluations.find((evaluation) => evaluation.verdict === "inconclusive");

  if (breached.length > 0) {
    const matchedFiles = dedupe(breached.flatMap((evaluation) => evaluation.matchedFiles));
    const summary = breached.map((evaluation) => evaluation.summary).join(" ");
    return {
      foundationId: rule.id,
      rule: rule.rule,
      verdict: "violated",
      method: "deterministic",
      summary,
      evidence: {
        evaluator: "repository_current_state",
        summary,
        // A tree does not record which commit introduced a path - GitHub's API
        // does not answer that without walking history, which this pass
        // deliberately does not do. The anchor is therefore null and the branch
        // heads that do carry the breach stand in the evidence. Resolution treats
        // a missing anchor as informational, not as a refusal (docs/20 step 12).
        commits: [],
        matchedFiles,
        commitSha: "",
        firstBreachCommitSha: null,
        branches,
        // Recorded, not swallowed: the rule is breached *and* the repository
        // could not be fully read. The gap is what a later pass must clear
        // before the cycle can close, so it travels with the detection.
        coverageComplete: reader.coverageComplete && unknown === undefined,
        unknownBecause: unknown?.unknownBecause ?? null,
      },
    };
  }

  // Nothing was found. Whether that is a clean result or an unknown is the whole
  // safety question, and the answer is only ever "clean" when the entire
  // repository was read. An incomplete listing, an unreadable branch, an
  // exhausted budget, a missing default branch, or a rule no tree can decide all
  // land here as `insufficient`, which is what leaves an existing row alone.
  if (!reader.coverageComplete || unknown !== undefined) {
    const reason = unknown?.unknownBecause ?? reader.coverageCauses[0]?.code ?? null;
    logUndecidedRule(rule.id, reader, reason, unknown?.summary ?? null);
    return inconclusiveResult(rule, branches, {
      summary:
        unknown?.summary ??
        "The repository could not be fully described, so this rule was not decided.",
      unknownBecause: reason,
    });
  }

  return {
    foundationId: rule.id,
    rule: rule.rule,
    verdict: "satisfied",
    method: "deterministic",
    summary: evaluations.map((evaluation) => evaluation.summary).join(" "),
    evidence: {
      evaluator: "repository_current_state",
      summary: evaluations.map((evaluation) => evaluation.summary).join(" "),
      commits: [],
      // Deliberately empty. A satisfied result that carries matched paths reads
      // as a detection to anything reading `evidence`, and it would also feed the
      // merge on a later breach paths it never had.
      matchedFiles: [],
      commitSha: "",
      firstBreachCommitSha: null,
      branches,
      coverageComplete: true,
      unknownBecause: null,
    },
  };
}

/**
 * Say why a rule came back undecided, per branch.
 *
 * ## Why this exists
 *
 * `insufficient` was doing four different jobs. A branch GitHub would not return,
 * a truncated tree, a rate limit, a ceiling the pass ran into, and a rule family
 * no tree can decide all produced the same verdict, the same stored code on a
 * generic fallback, and nothing on the server. An operator reading the row could
 * not tell a repository problem from a Veben problem, and the two have completely
 * different fixes.
 *
 * ## Budget exhaustion is the one that hid best
 *
 * The budget used to fund 40 content reads while its readers were entitled to 96
 * across the branch list, so branches past the fifth returned
 * `request_budget_exhausted` and their rules were recorded as undecided - a claim
 * about the repository that was entirely a claim about Veben's own arithmetic.
 * Nothing recorded that. Now every undecided rule names the branches involved and
 * their cause codes, so "budget exhausted on branches X, Y" is distinguishable
 * from "X could not be read at all", and the first is visibly not the project's
 * fault.
 *
 * ## What is and is not in this line
 *
 * The Foundation row's `id` and the branch names, because both are needed to act.
 * No rule text, no file paths, no content, and no counts of matched files - the
 * privacy contract in lib/analytics/events.ts holds. Branch names are kept out of
 * the routine per-capture summary lines for the same reason; this is the one place
 * they are earned, because a diagnostic that cannot name the branch it is about is
 * not a diagnostic.
 */
function logUndecidedRule(
  foundationId: string,
  reader: RepositoryStateReader,
  summaryReason: string | null,
  detail: string | null,
): void {
  // A branch that could not be read *and* a branch whose reads ran out are both
  // relevant, and only including the first is how the budget case stays invisible:
  // a reader whose tree came back fine is `status: "ready"` even when it could not
  // read a single candidate file inside its own allowance. So the filter is on
  // recorded causes, not on readiness.
  const affectedBranches = reader.branches
    .filter(
      (branch) => branch.reader.status !== "ready" || branch.reader.inconclusiveCauses.length > 0,
    )
    .map((branch) => ({
      branch: branch.name,
      readable: branch.reader.status === "ready",
      // The distinction the whole line exists for: money ran out, or the branch
      // could not be read. Both end as `inconclusive`, and they are not the same
      // event and not the same fix.
      reasons: [...new Set(branch.reader.inconclusiveCauses.map((cause) => cause.code))],
      contentReadsUsed: branch.reader.contentReadsUsed,
    }));

  // A cause code first, prose second. The evaluation's own `unknownBecause` is a
  // sentence written for a person ("The credential candidate ... could not be read"),
  // which is right in the row and useless in a log an operator greps. The codes come
  // from the readers, so they are the same vocabulary the stored causes use.
  const reason =
    affectedBranches.flatMap((branch) => branch.reasons)[0] ??
    dedupe(reader.coverageCauses.map((cause) => cause.code))[0] ??
    summaryReason;

  console.warn(
    "[foundation:detect:undecided]",
    JSON.stringify({
      foundationId,
      reason,
      detail,
      branchesRead: reader.branches.length,
      branchesAffected: affectedBranches.length,
      affectedBranches,
      coverageComplete: reader.coverageComplete,
      coverageReasons: reader.coverageCauses.map((cause) => cause.code),
      requestsUsed: reader.requestsUsed,
      contentReadsUsed: reader.contentReadsUsed,
    }),
  );
}

/**
 * The undecided result.
 *
 * This is the shape that must never be mistaken for a clean one, so it carries
 * no matched files and an explicit code saying what was missing.
 */
function inconclusiveResult(
  rule: { id: string; rule: string },
  branches: RuleEvidence["branches"],
  detail: { summary: string; unknownBecause?: string | null },
): BranchDetectionResult {
  return {
    foundationId: rule.id,
    rule: rule.rule,
    verdict: "insufficient",
    method: "deterministic",
    summary: detail.summary,
    evidence: {
      evaluator: "repository_current_state",
      summary: detail.summary,
      commits: [],
      matchedFiles: [],
      commitSha: "",
      firstBreachCommitSha: null,
      branches,
      coverageComplete: false,
      unknownBecause: detail.unknownBecause ?? null,
    },
  };
}

/**
 * The branch states the decision was made from.
 *
 * Names and shas only, which is what the privacy contract allows: no content, no
 * file bodies. This is what makes a row readable as "breached on these branches"
 * without storing a row per branch.
 */
function describeBranches(reader: RepositoryStateReader): RuleEvidence["branches"] {
  return reader.branches.map((branch) => ({
    name: branch.name,
    commitSha: branch.sha,
    treeSha: branch.reader.resolvedTree,
    isDefault: branch.isDefault,
    readable: branch.reader.status === "ready",
  }));
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/** Type-only re-export so callers need not import two modules for one shape. */
export type { RuleEvidenceCommit, ScannableCommit };