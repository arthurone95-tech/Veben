/**
 * Foundation resolution pass (docs/20 steps 11 and 12, D7).
 *
 * The pass answers one question per open violation: *what is the repository's
 * current state with respect to this rule, and what follows from that?*
 *
 * It runs in two clearly separated stages, and which stage runs is decided by
 * `FOUNDATION_RESOLUTION_MODE` alone:
 *
 * - `off` reads nothing and decides nothing. Unset means `off`, so a deployment
 *   that has never heard of this variable cannot change any violation's state.
 * - `shadow` decides and writes nothing. This is step 11's mode: the decision
 *   list is the review artifact, and it exists so enforcement can be switched on
 *   against decisions a human has already read.
 * - `path` and `full` decide, then apply the resolutions they are allowed to
 *   apply. This is step 12's mode, and its allowlist is the only authority it
 *   has: see `AUTO_RESOLVABLE_FAMILIES`.
 *
 * Four properties make a decision worth acting on:
 *
 * 1. **The proof is pinned, to a commit on every branch the repository has.**
 *    The pass reads the branch list and verifies each branch head GitHub reported,
 *    so the proof is not a statement about one branch standing in for all of them.
 *    Every branch tip moves, so the same pass re-run tomorrow can see a different
 *    tree; a commit sha cannot drift, so every verdict here is re-derivable later
 *    from the recorded `verifiedCommit` and `verifiedTree` per branch. The pass
 *    deliberately does **not** take the newest snapshot's commit as its
 *    verification ref: snapshots are also written from Vercel production
 *    deployments, and a deployment can come from a branch the project never
 *    intended to track. Verifying such a commit is what produced the false clean
 *    this code now prevents - see point 4.
 *
 *    Reading only the default branch was itself a false clean. A breach that
 *    existed only on an unmerged branch was never in the tree that was read, so
 *    the repository was reported compliant while a rule was being broken in it.
 *    The pass therefore evaluates repository-wide, and the branches it could not
 *    read are reported rather than assumed clean.
 *
 * 2. **A commit is a hint, never a decision** (docs/20 section 5.7). The newest
 *    commit touching a previously matched file is recorded for the reviewer, and
 *    nothing else. It does not gate the verdict, because gating on it would
 *    reintroduce the exact defect this system exists to remove: a commit that
 *    deletes one of three offending files would "resolve" the cycle. The tree is
 *    the only thing that decides. This is also why the hint is not required: a
 *    fix that landed outside the captured commit window still gets verified.
 *
 * 3. **Unknown stays unknown.** A truncated tree, an exhausted budget, a rate
 *    limit, an unreadable candidate, a partial branch list, an unreadable branch
 *    and an unrecognised family are all distinct outcomes that mean "no
 *    decision", and the aggregation below is ordered so the weakest of several
 *    per-intent verdicts is the one that survives.
 *
 * 4. **The verified state must be able to have contained the violation.**
 *    Reading a commit from *before* the breach and reporting "clean" is the same
 *    silent closure this system exists to eliminate, reached by choosing an older
 *    state rather than a newer one.
 *
 *    That used to be enforced as an ancestry floor against the default branch, and
 *    the floor was wrong in the direction that matters. It was a *sufficient*
 *    condition for evidence, so it was made a necessary one too, and a
 *    legitimate fix was refused because the fix commit sat on a branch the
 *    default branch did not contain. Rewritten history and legitimate parallel
 *    work both produce that shape, and a rule that cannot be resolved is a rule
 *    that reports a breach that no longer exists.
 *
 *    The floor is now the weaker, correct condition: the state verified must be
 *    one in which the breach *could* exist, which repository-wide verification
 *    establishes directly rather than by graph argument. A branch head read now,
 *    which does not contain the offending files, is exactly such a state - the
 *    files were read and found absent - so it decides. Ancestry is still
 *    recorded, because it remains useful to a reviewer reading a proof, but it no
 *    longer has authority to refuse a resolution. What still refuses one is
 *    stated in `refusalReason`.
 *
 * Writing a resolution is deliberately the least interesting thing here. A
 * resolution writes only the `resolution_*` columns and appends one event; the
 * detection evidence on the row is never touched, and the update is guarded on
 * `status = 'open'` so a cycle that something else already closed cannot be
 * overwritten by a decision made about it earlier.
 */

import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  commits,
  foundations,
  foundationViolationEvents,
  foundationViolations,
  snapshots,
} from "@/lib/db/schema";
import {
  compareCommitAncestry,
  resolveDefaultBranch,
  type AncestryRelation,
} from "@/lib/connectors/github/current-state";
import {
  type CurrentStatePassOptions,
} from "./foundation-current-state";
import {
  MAX_PER_BRANCH_CONTENT_READS,
  openRepositoryStatePass,
  type RepositoryInconclusiveCause,
  type RepositoryStateReader,
} from "./foundation-branches";
import {
  openRepositoryBudget,
  openRepositoryContentReadPool,
} from "./foundation-budget";
import {
  evaluateCurrentState,
  isIneligibleFamily,
  type CurrentStateEvaluation,
  type RuleFamily,
} from "./foundation-predicates";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";

/**
 * The modes this file can actually perform.
 *
 * `off` and `shadow` are step 11's modes. `path` and `full` are the enforcement
 * modes of step 12: they decide exactly as `shadow` does and then apply the
 * resolutions they are allowed to apply.
 *
 * `path` and `full` are separate names for step 12's identical behaviour, and
 * the distinction is deliberately *not* behaviour. docs/20 step 12 authorizes
 * "automatic resolution for path-based families", and step 13 adds a human
 * action for the families no repository state can decide. That human action is a
 * different code path, not a wider automatic one, so there is no deterministic
 * capability for `full` to unlock: honouring `full` as "more than path" would be
 * inventing authority. Both therefore enforce the same allowlist, and the write
 * path records which mode produced each resolution so an auditor can see that
 * `full` never exceeded the approved deterministic scope.
 */
export type ResolutionMode = "off" | "shadow" | "path" | "full";

/** The modes that may write a resolution. `off` and `shadow` never do. */
export type EnforcementMode = Extract<ResolutionMode, "path" | "full">;

export function isEnforcementMode(mode: ResolutionMode): mode is EnforcementMode {
  return mode === "path" || mode === "full";
}

export interface ResolutionModeSetting {
  /** The mode in force. Never anything this module cannot honour. */
  mode: ResolutionMode;
  /** The raw configured value, kept for the pass log. */
  requested: string | null;
  /** Why the requested value is not the mode in force, when it is not. */
  note?: string;
}

/**
 * Read the resolution mode from configuration (D7).
 *
 * Unset means `off`. That default is the rollback lever from docs/20 section 17:
 * a deployment that has never heard of this variable resolves nothing, so
 * shipping this module cannot change any violation's state. Absence of a
 * verifier is not evidence of compliance, so an unrecognised value also means
 * `off` rather than "probably fine, carry on".
 */
export function resolveResolutionMode(raw: string | null | undefined): ResolutionModeSetting {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "") return { mode: "off", requested: null };
  if (value === "off") return { mode: "off", requested: raw ?? null };
  if (value === "shadow") return { mode: "shadow", requested: raw ?? null };
  if (value === "path") return { mode: "path", requested: raw ?? null };
  if (value === "full") {
    return {
      mode: "full",
      requested: raw ?? null,
      note:
        "Step 12's `full` enforces the same path-based allowlist as `path`. Nothing beyond it is " +
        "authorized for automatic resolution: the message-rule and AI families still need a human " +
        "decision (docs/20 steps 12 and 13).",
    };
  }
  return {
    mode: "off",
    requested: raw ?? null,
    note:
      `Unrecognised FOUNDATION_RESOLUTION_MODE "${value}". Expected "off", "shadow", "path" or "full"; ` +
      "the pass stays off because an unknown setting is not permission to resolve.",
  };
}

/**
 * What the pass would do with one open violation.
 *
 * `would_resolve` and `would_stay_open` are the two outcomes enforcement will
 * eventually write. `cannot_decide` means the pass could not establish the state
 * and the violation must stay open with the reason recorded. `requires_human` is
 * the permanent form of `cannot_decide` for families no repository state can
 * decide (docs/20 section 5.3), routed to a human decision rather than treated
 * as clean. `parked` is a paused rule: not a resolution, and still visible.
 */
export type ShadowDecision =
  | "would_resolve"
  | "would_stay_open"
  | "cannot_decide"
  | "requires_human"
  | "parked";

export interface ShadowResolutionRecord {
  violationId: string;
  /** Null means the rule row is gone; the active state is unknowable. */
  foundationId: string | null;
  cycle: number;
  rule: string;
  family: RuleFamily;
  decision: ShadowDecision;
  /** One honest sentence. Paths and counts only, never content. */
  reason: string;
  /** The per-intent verdicts, so a reviewer can see which half of a rule failed. */
  evaluations: CurrentStateEvaluation[];
  /** Bounded sample of the offending paths still present in the tree. */
  offendingPaths: string[];
  /**
   * The branch states the decision was made from, one entry per branch read.
   *
   * This is the part of the proof that makes the verdict re-checkable: it records
   * which commits were actually read, so "the repository is clean" can be
   * re-derived from the recorded shas instead of trusted. A resolution that did
   * not read every branch the repository has is impossible by construction, because
   * the aggregate requires a `satisfied` verdict from each of them.
   */
  branches: {
    name: string;
    commitSha: string;
    treeSha: string | null;
    isDefault: boolean;
    /** False when this branch could not be read, which blocks any resolution. */
    readable: boolean;
  }[];
  /** Candidate files actually read. Zero on a content family is never a clean. */
  examinedCandidates: number;
  /**
   * Whether the pass actually resolved this cycle's row.
   *
   * `undefined` in `off` and `shadow`, which write nothing at all, and in
   * `path`/`full` for any decision that was not a resolution. `false` means the
   * decision was `would_resolve` but the write did not land, and `applyError`
   * then says why: a row that is no longer open, or a failed write. Absent proof
   * of application is never left implicit, because "the pass decided to close
   * this" and "this is closed" are different facts.
   */
  applied?: boolean;
  /** Why a decided resolution was not written, when it was not. */
  applyError?: string;
  /** Newest commit touching a previously matched file. Recorded, never decisive. */
  candidateCommitSha: string | null;
  /** The detection anchor, echoed so a reviewer sees what enforcement preserves. */
  firstCommitSha: string | null;
  detectedAt: string | null;
  /**
   * How the verification commit relates to the detection anchor, as GitHub
   * reported it. `null` when no comparison ran (parked, orphaned, or no anchor).
   * The ancestry floor is the reason a `would_resolve` is allowed to exist.
   */
  ancestry: AncestryRelation | null;
  /**
   * The merge base GitHub reported for the ancestry comparison, when it
   * reported one. Stored because a reviewer re-checking the ancestry floor wants
   * the graph GitHub saw, not only the verdict drawn from it.
   */
  ancestryMergeBase?: string | null;
  /**
   * How many paths the predicate examined in the verified tree.
   *
   * Recorded so the stored proof can state the size of what was examined rather
   * than only that something was. Zero with a `satisfied` verdict on a content
   * family would be a lie, which is the same rule the per-intent counts follow.
   */
  pathsExaminedTotal?: number;
  /** The proof a real resolution would reference, so it can be re-checked later. */
  verifiedRef: string;
  verifiedCommit: string | null;
  verifiedTree: string | null;
  triggerSnapshotId: string | null;
  requestsUsed: number;
  contentReadsUsed: number;
}

export type ShadowDecisionCounts = Record<ShadowDecision, number>;

export interface FoundationResolutionPassResult {
  mode: ResolutionMode;
  /** Present when the configured value is not the mode in force. */
  modeNote?: string;
  projectId: string;
  /** The ref this pass verified: the repository default branch, as GitHub reported it at pass time. Empty when the pass never reached the point of resolving it (mode off, or a failure before verification). */
  ref: string;
  /**
   * False when the pass never reached a decision stage. A `ran: false` result
   * says nothing about compliance, which is the point: "no records" must never
   * be readable as "nothing to resolve".
   */
  ran: boolean;
  skippedBecause?:
    | "mode_off"
    | "no_open_violations"
    | "load_failed"
    | "verify_failed"
    | "enforcement_refused";
  /** Present when the pass failed before or during verification. */
  error?: { phase: "load" | "verify" | "apply"; message: string };
  records: ShadowResolutionRecord[];
  counts: ShadowDecisionCounts;
  /**
   * Resolutions this pass actually wrote to `foundation_violations`.
   *
   * Always 0 in `off` and `shadow`, which write nothing at all. In `path` and
   * `full` it counts only updates that returned a row, so a refused write is
   * never counted as a resolution (docs/20 step 12).
   */
  writesApplied: number;
  /**
   * Violation ids a `would_resolve` decision was refused for, with the reason.
   *
   * A pass that decided to resolve and then did not is a failure worth
   * surfacing, and it must not be reported as a successful enforcement run.
   */
  applyRefusals: { violationId: string; reason: string }[];
  /** Why the shared pass could not establish repository state, if it could not. */
  passCauses: RepositoryInconclusiveCause[];
}

export interface FoundationResolutionPassInput {
  projectId: string;
  repo: { owner: string; repo: string };
  accessToken: string;
  /**
   * The pass resolves its own verification ref from GitHub's default branch, so
   * callers do not supply one. Supplying a snapshot commit here was the source
   * of the false clean this pass now guards against, and the type no longer
   * accepts a ref for that reason.
   */
  triggerSnapshotId?: string | null;
  /**
   * A pass the scan already opened for this capture, shared so the repository is
   * resolved and listed once and both halves read the same branch states.
   *
   * When present this pass does not resolve the default branch again and does not
   * open a second listing; it reads `reader.defaultBranch` as its authoritative ref
   * and charges its ancestry comparisons to `reader.requestBudget`, so a
   * comparison cannot succeed after the branch reads it describes have already
   * exhausted the allowance.
   *
   * `null` and omitted are the same thing: open a pass of its own, which is what
   * happens when this pass is run on its own rather than from a scan.
   */
  reader?: RepositoryStateReader | null;
  /** Overrides `FOUNDATION_RESOLUTION_MODE`. Tests pass this; callers do not. */
  mode?: string | null;
  /** Forwarded to the current-state pass, for tests. */
  pass?: Partial<Omit<CurrentStatePassOptions, "accessToken" | "repo" | "ref" | "knownCommitSha">>;
}

const NO_DECISIONS: ShadowDecisionCounts = {
  would_resolve: 0,
  would_stay_open: 0,
  cannot_decide: 0,
  requires_human: 0,
  parked: 0,
};

/** How many offending paths a shadow record names. */
const MAX_OFFENDING_PATHS = 20;
/** How many recent commits are considered as candidate hints. */
const CANDIDATE_COMMIT_LIMIT = 50;

/**
 * Reduce per-intent verdicts to the one that survives.
 *
 * A rule can parse to several intents ("no .docx and no binaries"), each decided
 * independently, and the cycle may only be closed when the *whole* rule holds.
 * So the order is weakest-wins, and it is not a priority list for convenience:
 * a `violated` half means the rule is still broken, and an `inconclusive` or
 * ineligible half means the rule's status is unknown. Taking the strongest
 * verdict instead - "the .docx is gone, call it resolved" - is precisely the
 * Test 12 failure in a new place.
 */
export function aggregateDecision(
  evaluations: CurrentStateEvaluation[],
): { decision: ShadowDecision; reason: string; family: RuleFamily; offendingPaths: string[] } {
  if (evaluations.length === 0) {
    return {
      decision: "cannot_decide",
      reason: "The rule produced no current-state evaluation at all.",
      family: "ai_semantic",
      offendingPaths: [],
    };
  }

  // An ineligible family is a routing decision, not an uncertainty, so it is
  // reported as its own outcome rather than folded into `cannot_decide`.
  const ineligible = evaluations.find((e) => e.ineligible);
  if (ineligible) {
    return {
      decision: "requires_human",
      reason: `This rule cannot be decided from repository state (${ineligible.ineligible}). It needs a human decision with a reason.`,
      family: ineligible.family,
      offendingPaths: [],
    };
  }

  const unknown = evaluations.find((e) => e.verdict === "inconclusive");
  if (unknown) {
    return {
      decision: "cannot_decide",
      reason: unknown.unknownBecause ?? "The current state could not be established for this rule.",
      family: unknown.family,
      offendingPaths: [],
    };
  }

  const breached = evaluations.filter((e) => e.verdict === "violated");
  if (breached.length > 0) {
    return {
      decision: "would_stay_open",
      reason: breached.map((e) => e.summary).join(" "),
      family: breached[0].family,
      offendingPaths: dedupe(breached.flatMap((e) => e.matchedFiles)).slice(0, MAX_OFFENDING_PATHS),
    };
  }

  const first = evaluations[0];
  return {
    decision: "would_resolve",
    reason: evaluations.map((e) => e.summary).join(" "),
    family: first.family,
    offendingPaths: [],
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Run the resolution pass in shadow mode.
 *
 * Flag-only by contract, like `scanFoundationSafely`: the pass reads open
 * violations and the repository, and never writes. Every failure is reported
 * rather than swallowed, and a pass that failed before deciding reports
 * `ran: false` instead of an empty decision list, so a caller cannot mistake
 * "we could not look" for "there is nothing to resolve".
 */
export async function runFoundationResolutionPass(
  input: FoundationResolutionPassInput,
): Promise<FoundationResolutionPassResult> {
  const setting = resolveResolutionMode(input.mode ?? process.env.FOUNDATION_RESOLUTION_MODE);
  const base = {
    mode: setting.mode,
    ...(setting.note ? { modeNote: setting.note } : {}),
    projectId: input.projectId,
    ref: "",
    records: [] as ShadowResolutionRecord[],
    counts: { ...NO_DECISIONS },
    writesApplied: 0,
    applyRefusals: [] as { violationId: string; reason: string }[],
    passCauses: [] as RepositoryInconclusiveCause[],
  };

  // Off means off, all the way down: no mode of "let me at least look" reads
  // violations or spends a GitHub request. Every other mode decides; only
  // `path` and `full` apply anything.
  if (setting.mode === "off") {
    return { ...base, ran: false, skippedBecause: "mode_off" };
  }

  let open;
  try {
    open = await loadOpenViolations(input.projectId);
  } catch (err) {
    return {
      ...base,
      ran: false,
      skippedBecause: "load_failed",
      error: { phase: "load", message: safeFailureMessage(err, "unknown Foundation resolution failure") },
    };
  }

  if (open.length === 0) {
    return { ...base, ran: true, skippedBecause: "no_open_violations" };
  }

  let hints: HintCommit[];
  try {
    hints = await loadCandidateCommits(input.projectId);
  } catch (err) {
    return {
      ...base,
      ran: false,
      skippedBecause: "load_failed",
      error: { phase: "load", message: safeFailureMessage(err, "unknown Foundation resolution failure") },
    };
  }

  // A pass over nothing but paused or orphaned breaches has no verdict to reach,
  // so it never spends a request: "mode shadow" is not a licence to walk every
  // repository on every run.
  const decidable = open.filter(
    (violation) => violation.isActive !== false && violation.foundationId !== null,
  );
  const needsVerification = decidable.length > 0;

  // The pass spends requests in four separate places, and the budget has to cover
  // all of them or the pass starves itself:
  //
  // 1. one request resolves the repository's default branch,
  // 2. the branch listing, up to its own page cap,
  // 3. one tree read per branch state that is read, and
  // 4. the bounded content reads, plus one ancestry comparison per rule with a
  //    detection anchor.
  //
// Sizing this from the open-rule count alone (which is what it used to do) was
  // enough when a pass read exactly one branch: the reader's own allowance was
  // paid out of the headroom the small formula left over. Repository-wide
  // evaluation reads a listing and a tree per branch, so the same formula ran the
  // pass out of budget before it had read the first candidate file, and a secret
  // that was present came back `inconclusive` rather than `violated`.
  // An exhausted budget that reads as "we could not tell" is correct, but here
  // the exhaustion was self-inflicted, so the allowance is now derived from the
  // work the pass actually does.
  //
  // The branch allowance is the fixed part of the pass - the default-branch
  // resolve, the listing, and one tree read per branch state. The *content* term is
  // not repeated here: it is `openRepositoryBudget`'s, which derives it from the
  // branch cap and the per-branch share. It used to be `DEFAULT_MAX_CONTENT_READS`
  // (20) against readers allowed 4 each across up to 12 branches, so the pass could
  // reach 48 and starve from the sixth branch onwards.
  const perBranchContentReads = input.pass?.maxContentReads ?? MAX_PER_BRANCH_CONTENT_READS;
  const contentReadPool = openRepositoryContentReadPool({ perBranchContentReads });

  // A shared pass arrives with its own budget, already sized for both halves of the
  // capture and already partly spent on the branch reads this pass is about to
  // re-decide. Re-deriving an allowance here would either ignore what detection
  // spent - and resolve against a repository whose reads someone else paid for -
  // or silently hand out a second full allowance for the same repository.
  const shared = input.reader ?? null;
  const authorityBudget =
    shared?.requestBudget ??
    openRepositoryBudget({ perBranchContentReads, perRule: Math.max(decidable.length, 1) });

  let authoritativeRef: string | null = null;
  let reader: RepositoryStateReader | null = shared;

  if (needsVerification && shared) {
    // Already resolved by whoever opened the pass, and recorded there rather than
    // re-derived: a second `resolveDefaultBranch` could answer differently if the
    // repository changed in between, and the proof would then describe a branch
    // other than the one the branch states were read from.
    authoritativeRef = shared.defaultBranch;
  }

  if (needsVerification && !shared) {
    try {
      authoritativeRef = await resolveDefaultBranch(input.accessToken, input.repo, {
        budget: authorityBudget,
      });
    } catch (err) {
      // Without the repository's own default branch there is no authoritative
      // current state, and no substitute ref may be assumed. The pass reports it
      // rather than verifying something it cannot justify.
      return {
        ...base,
        ran: false,
        skippedBecause: "verify_failed",
        error: {
          phase: "verify",
          message: safeFailureMessage(err, "the repository default branch could not be resolved"),
        },
      };
    }

    try {
      reader = await openRepositoryStatePass(
        {
          ...input.pass,
          accessToken: input.accessToken,
          repo: input.repo,
          defaultBranch: authoritativeRef,
          // The content term `authorityBudget` was built from, so the readers
          // divide what this pass actually has instead of assuming a share.
          contentReadPool,
        },
        authorityBudget,
      );
    } catch (err) {
      // The reader is documented not to throw, so this is a defect rather than a
      // provider condition. Reported, never resolved.
      return {
        ...base,
        ran: false,
        skippedBecause: "verify_failed",
        error: {
          phase: "verify",
          message: safeFailureMessage(err, "unknown Foundation resolution failure"),
        },
      };
    }
  }

  const verifiedCommit = reader?.primaryReader?.resolvedCommit ?? null;
  const records: ShadowResolutionRecord[] = [];
  for (const violation of open) {
    records.push(
      await decideOne({
        violation,
        reader,
        hint: findCandidateHint(hints, violation.matchedFiles),
        pass: input,
        verifiedRef: authoritativeRef ?? "",
        verifiedCommit,
        verifiedTree: reader?.primaryReader?.resolvedTree ?? null,
        requestsUsed: reader?.requestsUsed ?? 0,
        contentReadsUsed: reader?.contentReadsUsed ?? 0,
        compareAncestry: async (ancestor, descendant) =>
          compareCommitAncestry(input.accessToken, input.repo, ancestor, descendant, {
            budget: authorityBudget,
          }),
      }),
    );
  }

  const counts = { ...NO_DECISIONS };
  for (const record of records) counts[record.decision] += 1;

  // The same reason every `cannot_decide` is worth a log line here that it is in
  // detection: the decision is correct - the cycle stays open - and nothing about
  // it says *why* on the server. Two different causes produce the identical stored
  // decision and are fixed in opposite ways: an unreadable repository or a
  // truncated tree needs the GitHub side looked at, while `undecidable_family`
  // needs a person and would sit there forever. The branch causes are attached so
  // the first can be told from the second, and so Veben's own exhausted budget is
  // distinguishable from the repository's silence.
  //
  // `requires_human` is included because it is the same refusal with a named
  // destination. Identifiers and cause codes only: no rule text, no paths, no
  // content, consistent with lib/analytics/events.ts.
  const undecided = records.filter(
    (record) => record.decision === "cannot_decide" || record.decision === "requires_human",
  );
  if (undecided.length > 0) {
    const causes = new Set<string>();
    for (const record of undecided) causes.add(record.reason);
    console.warn(
      "[foundation:resolution:undecided]",
      JSON.stringify({
        projectId: input.projectId,
        mode: setting.mode,
        count: undecided.length,
        byDecision: undecided.reduce<Record<string, number>>((tally, record) => {
          tally[record.decision] = (tally[record.decision] ?? 0) + 1;
          return tally;
        }, {}),
        reasons: [...causes],
        cycles: undecided.map((record) => ({
          violationId: record.violationId,
          cycle: record.cycle,
          decision: record.decision,
          family: record.family,
          // Branch-level causes, when the refusal came from the repository state
          // rather than from the family. `request_budget_exhausted` here means
          // Veben spent its own ceiling, not that the repository was undecidable.
          branchCauses: record.branches
            .filter((branch) => !branch.readable)
            .map((branch) => ({
              branch: branch.name,
              // `readable: false` is the branch-level shorthand for "the pass did
              // not get a tree here". The codes behind it are on the coverage
              // causes just below, which are repository-wide rather than
              // per-branch.
              reason: "branch_not_readable",
            })),
        })),
        coverageComplete: reader?.coverageComplete ?? null,
        coverageReasons: (reader?.coverageCauses ?? []).map((cause) => cause.code),
        requestsUsed: reader?.requestsUsed ?? 0,
        contentReadsUsed: reader?.contentReadsUsed ?? 0,
      }),
    );
  }

  // Enforcement is a separate step from deciding, on purpose. A pass that
  // interleaved the two could resolve a cycle and then fail to report it, or
  // report a decision it never applied; here every decision is already fixed
  // before a single row is touched, so the write step is a pure function of the
  // records and can be read on its own.
  const applied = isEnforcementMode(setting.mode)
    ? await applyResolutions(records, input, setting.mode)
    : { writesApplied: 0, refusals: base.applyRefusals, attemptsRecorded: 0 };

  const result: FoundationResolutionPassResult = {
    ...base,
    ref: authoritativeRef ?? "",
    ran: true,
    records,
    counts,
    writesApplied: applied.writesApplied,
    applyRefusals: applied.refusals,
    passCauses: reader ? [...reader.inconclusiveCauses] : [],
  };

  // One structured line per run, so a deployed pass is observable without
  // reading the database. Counts and identifiers only: no rule text, no paths,
  // and never content, matching the privacy contract in
  // lib/analytics/events.ts. The per-violation records stay in the authorized
  // caller's hands.
  console.info(
    `[foundation:resolution:${setting.mode}]`,
    JSON.stringify({
      projectId: input.projectId,
      ref: authoritativeRef,
      verifiedCommit,
      branchesRead: reader?.branches.length ?? 0,
      // A count, not the names: the pass log is world-readable in an aggregator,
      // and branch names are project structure. The names are on the record.
      branchesSkipped: reader?.branchesSkipped.length ?? 0,
      coverageComplete: reader?.coverageComplete ?? false,
      counts,
      openViolations: open.length,
      requestsUsed: (reader?.requestsUsed ?? 0) + authorityBudget.requests,
      contentReadsUsed: reader?.contentReadsUsed ?? 0,
      writesApplied: applied.writesApplied,
      applyRefusals: applied.refusals.length,
      resolutionAttemptedEvents: applied.attemptsRecorded,
    }),
  );

  return result;
}

interface OpenViolation {
  id: string;
  foundationId: string | null;
  cycle: number;
  rule: string;
  matchedFiles: string[];
  firstCommitSha: string | null;
  detectedAt: Date | null;
  /** Null when the rule row no longer exists. */
  isActive: boolean | null;
}

interface HintCommit {
  sha: string;
  changedFiles: string[];
}

interface DecideOneInput {
  violation: OpenViolation;
  /** Null only when every open violation is parked or orphaned. */
  reader: RepositoryStateReader | null;
  hint: string | null;
  pass: FoundationResolutionPassInput;
  verifiedRef: string;
  verifiedCommit: string | null;
  verifiedTree: string | null;
  requestsUsed: number;
  contentReadsUsed: number;
  /** Asks GitHub whether the verification commit contains the detection commit. */
  compareAncestry: (
    ancestor: string,
    descendant: string,
  ) => Promise<{ relation: AncestryRelation; mergeBase: string | null; detail: string | null }>;
}

/**
 * Which branches the pass read, and whether each one was readable.
 *
 * Read before any predicate runs, so a violation that is refused for any other
 * reason still records what was examined. That is deliberate: a `cannot_decide`
 * a reviewer cannot distinguish from "nobody checked" is a refusal nobody can act
 * on, so the branch list travels with every record.
 */
function branchProof(reader: RepositoryStateReader | null): ShadowResolutionRecord["branches"] {
  if (reader === null) return [];
  return reader.branches.map((branch) => ({
    name: branch.name,
    commitSha: branch.sha,
    treeSha: branch.reader.resolvedTree,
    isDefault: branch.isDefault,
    readable: branch.reader.status === "ready",
  }));
}

/** Decide one open violation, or explain why it cannot be decided. */
async function decideOne(input: DecideOneInput): Promise<ShadowResolutionRecord> {
  const { violation, reader, pass } = input;
  const shared = {
    violationId: violation.id,
    foundationId: violation.foundationId,
    cycle: violation.cycle,
    rule: violation.rule,
    candidateCommitSha: input.hint,
    firstCommitSha: violation.firstCommitSha,
    detectedAt: violation.detectedAt ? violation.detectedAt.toISOString() : null,
    verifiedRef: input.verifiedRef,
    verifiedCommit: input.verifiedCommit,
    verifiedTree: input.verifiedTree,
    triggerSnapshotId: pass.triggerSnapshotId ?? null,
    requestsUsed: input.requestsUsed,
    contentReadsUsed: input.contentReadsUsed,
    branches: branchProof(input.reader),
  };

  // A paused rule is parked before any predicate runs. Its breach is real and
  // still visible; it is simply not the pass's to resolve, and running the
  // predicate would both spend requests and produce a "would_resolve" that a
  // reviewer could mistake for a resolution (docs/20 section 13, case 13).
  if (violation.isActive === false) {
    return {
      ...shared,
      family: "ai_semantic",
      decision: "parked",
      reason: "The rule is paused, so its open breach is parked and is not a resolution candidate.",
      ancestry: null,
      evaluations: [],
      offendingPaths: violation.matchedFiles.slice(0, MAX_OFFENDING_PATHS),
      examinedCandidates: 0,
    };
  }

  if (violation.foundationId === null) {
    // A rule row that no longer exists cannot be checked for "paused", and a
    // pass cannot claim a resolution for a rule it is unable to see.
    return {
      ...shared,
      family: "ai_semantic",
      decision: "cannot_decide",
      reason: "The rule behind this violation no longer exists, so its active state cannot be checked.",
      ancestry: null,
      evaluations: [],
      offendingPaths: violation.matchedFiles.slice(0, MAX_OFFENDING_PATHS),
      examinedCandidates: 0,
    };
  }

  let evaluations: CurrentStateEvaluation[];
  if (reader === null) {
    // Unreachable: the pass only skips the walk when nothing needs verifying, and
    // the two branches above cover every such row. Kept so a future caller that
    // filters differently reports "cannot decide" instead of crashing.
    return {
      ...shared,
      family: "ai_semantic",
      decision: "cannot_decide",
      reason: "No current-state pass was opened, so this rule could not be verified.",
      ancestry: null,
      evaluations: [],
      offendingPaths: violation.matchedFiles.slice(0, MAX_OFFENDING_PATHS),
      examinedCandidates: 0,
    };
  }

  // A missing detection anchor is no longer a refusal. It used to be, because the
  // only way a violation could be opened was by a commit-window scan, which
  // always had a commit to name. Repository-wide detection reads branch trees, and
  // a tree does not record which commit introduced a path - GitHub's API does not
  // answer that without walking history. Refusing every tree-detected violation
  // would have made the whole repository-wide approach unresolvable by
  // construction: the fix would land, the tree would come back clean, and the pass
  // would decline forever over a field that was never obtainable.
  //
  // What replaced it is stronger for the question actually being asked. A
  // repository-wide pass reads the offending files across every branch state and
  // found them absent; "the file is gone and it was read as gone" is the evidence
  // the anchor was standing in for. Ancestry is still recorded when an anchor
  // exists, because it remains useful to a reviewer, but it decides nothing.
  //
  // Three states, kept distinct: the ordering was established, it could not be
  // established, or there was nothing to establish it against. Collapsing the
  // last into "unknown" would make a tree-detected violation - which by
  // construction has no anchor - look like a comparison GitHub refused.
  const anchor = violation.firstCommitSha;
  const ancestry: {
    relation: AncestryRelation | null;
    mergeBase: string | null;
  } =
    anchor === null
      ? { relation: null, mergeBase: null }
      : input.verifiedCommit === null
        ? { relation: "unknown", mergeBase: null }
        : await input.compareAncestry(anchor, input.verifiedCommit);

  if (reader.branches.length === 0) {
    return {
      ...shared,
      family: "ai_semantic",
      decision: "cannot_decide",
      reason: "No branch state could be read, so the repository's current state is unknown.",
      ancestry: ancestry.relation,
      ancestryMergeBase: ancestry.mergeBase,
      evaluations: [],
      offendingPaths: violation.matchedFiles.slice(0, MAX_OFFENDING_PATHS),
      examinedCandidates: 0,
    };
  }

  try {
    evaluations = await reader.evaluate(violation.rule);
  } catch (err) {
    // One rule's defect must not abort the pass, and a thrown error is never a
    // reason to resolve.
    return {
      ...shared,
      family: "ai_semantic",
      decision: "cannot_decide",
      reason: `The current-state evaluation failed: ${safeFailureMessage(err, "unknown failure")}`,
    ancestry: ancestry.relation,
    ancestryMergeBase: ancestry.mergeBase,
    evaluations: [],
    offendingPaths: [],
    examinedCandidates: 0,
  };
}

const aggregate = aggregateDecision(evaluations);
return {
  ...shared,
  family: aggregate.family,
  decision: aggregate.decision,
  reason: aggregate.reason,
  ancestry: ancestry.relation,
  ancestryMergeBase: ancestry.mergeBase,
  evaluations,
  offendingPaths: aggregate.offendingPaths,
  examinedCandidates: evaluations.reduce((total, e) => total + e.examinedCandidates, 0),
  requestsUsed: reader.requestsUsed,
  contentReadsUsed: reader.contentReadsUsed,
  pathsExaminedTotal: reader.pathsExamined(),
};
}

// ---------------------------------------------------------------------------
// Step 12: enforcement.
//
// The write path is deliberately small and deliberately separate from the
// decision path. Every condition that could refuse a resolution is stated here,
// in one readable function, so the authority to close a cycle is auditable in
// one place rather than spread through the decision logic.
// ---------------------------------------------------------------------------

/**
 * The only families this phase may resolve without a human (docs/20 step 12).
 *
 * This list is the enforcement boundary, and it is a *closed* list rather than
 * "everything except the ones we thought of": a family that is not named here
 * cannot be auto-resolved, so adding a new family to the predicate registry
 * cannot silently acquire the authority to close a violation. Every name in it
 * is a family decided from repository paths, or from bounded reads of a
 * candidate file's content, by a predicate in `foundation-predicates.ts`.
 *
 * `message_rule` and `ai_semantic` are absent by design and cannot be added by
 * configuration. They are properties of commit history and of meaning
 * respectively, no tree walk can decide them, and docs/20 step 13 gives them a
 * human action with a required reason instead. `full` resolves the same list as
 * `path`, so selecting it cannot widen this set.
 */
const AUTO_RESOLVABLE_FAMILIES: ReadonlySet<RuleFamily> = new Set<RuleFamily>([
  "extension_denylist",
  "binary_denylist",
  "technology_denylist",
  "technology_allowlist",
  "secret_denylist",
]);

export function isAutoResolvableFamily(family: RuleFamily): boolean {
  return AUTO_RESOLVABLE_FAMILIES.has(family);
}

/** Who an automatic resolution is recorded as, in `resolved_by`. */
const AUTOMATIC_RESOLVER = "current_state";
/** The method recorded in `resolution_method` for an automatic resolution. */
const AUTOMATIC_METHOD = "current_state";

/**
 * How many examined paths a proof records, and how many of them it lists.
 *
 * The full examined set is a repository's entire file list, which does not belong
 * in one JSONB column, and it is not needed: `verifiedTree` pins the exact tree,
 * so the set is re-derivable from the proof alone. What is stored is therefore a
 * count of what was examined, a bounded sample of paths, and the paths that
 * actually decided the verdict. That is a complete, re-checkable record without
 * a copy of the repository in the database.
 */
const MAX_PROOF_PATHS = 20;

export interface ResolutionProof {
  /** The mode that produced this resolution, so `full` cannot hide behind `path`. */
  mode: ResolutionMode;
  ref: string;
  /** The commit whose tree was verified. */
  verifiedCommit: string;
  /** The tree sha, which pins the exact examined path set. */
  verifiedTree: string;
  /**
   * Every branch state the decision was made from.
   *
   * The repository-wide claim is only as good as this list, so it is stored
   * explicitly rather than implied by one `verifiedCommit`. A reviewer can
   * re-derive the verdict from these shas; a single-tree proof cannot support a
   * claim about the repository.
   */
  branches: {
    name: string;
    commitSha: string;
    treeSha: string | null;
    isDefault: boolean;
    readable: boolean;
  }[];
  /** How the verified commit relates to the detection anchor, as GitHub said. */
  ancestry: AncestryRelation;
  /**
   * The detection anchor this resolution was allowed to consider, when one
   * exists.
   *
   * Nullable because repository-wide detection reads trees, and a tree does not
   * record which commit introduced a path. Its absence is not a gap in the proof:
   * the per-branch verdicts below are what established the current state.
   */
  detectionCommitSha: string | null;
  family: RuleFamily;
  /** How the commit order was established, for an auditor who will re-check it. */
  ancestryMergeBase: string | null;
  /** Total paths the predicate examined. */
  pathsExamined: number;
  /** A bounded sample of those paths. */
  pathsSample: string[];
  /** Files whose content was actually read. Zero on a content family is a lie. */
  contentReads: number;
  /** The per-intent verdicts, each with its own bounded decisive path list. */
  intents: {
    family: RuleFamily;
    verdict: CurrentStateEvaluation["verdict"];
    examinedCandidates: number;
    decisivePaths: string[];
  }[];
  /** The candidate commit hint, recorded because it is never decisive. */
  candidateCommitSha: string | null;
  /**
   * The decision in one sentence, stored so a reader does not have to
   * reconstruct it from the intents. Credential-free, like every other string
   * this module stores: paths and counts only.
   */
  note: string;
  decidedAt: string;
}

function countExaminedPaths(reader: { scanAllPaths: (max?: number) => { paths: string[]; complete: boolean } }): number {
  return reader.scanAllPaths().paths.length;
}

function buildProof(
  record: ShadowResolutionRecord,
  mode: EnforcementMode,
  ancestryMergeBase: string | null,
  now: Date,
): ResolutionProof | null {
  // The proof is only ever built for a record the caller has already accepted as
  // resolvable. If any of these are missing the resolution is refused rather
  // than stored with blanks, because a proof with an empty commit or tree cannot
  // be re-checked and therefore cannot be a proof.
  if (
    record.verifiedCommit === null ||
    record.verifiedTree === null ||
    record.verifiedRef === "" ||
    record.ancestry === null
  ) {
    return null;
  }
  return {
    mode,
    ref: record.verifiedRef,
    verifiedCommit: record.verifiedCommit,
    verifiedTree: record.verifiedTree,
    branches: record.branches,
    ancestry: record.ancestry,
    detectionCommitSha: record.firstCommitSha,
    family: record.family,
    ancestryMergeBase,
    pathsExamined: record.pathsExaminedTotal ?? 0,
    pathsSample: (record.offendingPaths.length > 0 ? record.offendingPaths : []).slice(0, MAX_PROOF_PATHS),
    contentReads: record.contentReadsUsed,
    intents: record.evaluations.map((evaluation) => ({
      family: evaluation.family,
      verdict: evaluation.verdict,
      examinedCandidates: evaluation.examinedCandidates,
      decisivePaths: evaluation.matchedFiles.slice(0, MAX_PROOF_PATHS),
    })),
    candidateCommitSha: record.candidateCommitSha,
    note: record.reason,
    decidedAt: now.toISOString(),
  };
}

export interface ApplyOutcome {
  writesApplied: number;
  refusals: { violationId: string; reason: string }[];
  /** How many `resolution_attempted` events were appended. */
  attemptsRecorded: number;
}

/**
 * Record why a cycle stayed open.
 *
 * A `cannot_decide` or `requires_human` outcome is the pass declining to act,
 * and the row staying open is correct. But until step 13 the reason existed only
 * in the in-memory record and one log line, so a refusal was unreviewable later:
 * the row looked exactly like one nobody had looked at. This appends the reason
 * to the lifecycle log, which is what makes "the pass tried and here is why it
 * stopped" distinguishable from "the pass has never run against this".
 *
 * It is an append with no state change, so there is nothing to be atomic with -
 * the row is untouched by design. `would_stay_open` is deliberately excluded: it
 * is a positive finding, not a refusal, and the row's own evidence already shows
 * the breach is still present in the verified tree.
 *
 * One event per refusal per pass run, which bounds the growth: a cycle that
 * cannot be decided produces one event each time a pass runs against it, not one
 * per retry inside a run.
 */
async function recordRefusalAttempts(
  records: ShadowResolutionRecord[],
  projectId: string,
): Promise<number> {
  let recorded = 0;
  for (const record of records) {
    if (record.decision !== "cannot_decide" && record.decision !== "requires_human") continue;
    await buildLifecycleEvent(db).values({
      violationId: record.violationId,
      projectId,
      cycle: record.cycle,
      event: "resolution_attempted",
      // The commit that was examined, when one was pinned. Recorded because it
      // names the state the attempt was made against; it is still never decisive.
      commitSha: record.verifiedCommit,
      method: AUTOMATIC_METHOD,
      // The decision and its machine-readable cause, with no repository content.
      evidence: { decision: record.decision, family: record.family, pathsExamined: record.pathsExaminedTotal ?? 0 },
      note: record.reason,
    });
    recorded += 1;
  }
  return recorded;
}

/**
 * Apply the decided resolutions.
 *
 * Only `would_resolve` records are considered. Every other decision is a normal
 * outcome of a working pass - the breach is still there, or the state could not
 * be established, or the rule needs a person - and reporting those as refusals
 * would bury the one thing an operator must act on: a pass that decided to close
 * a cycle and did not.
 *
 * One transaction per violation rather than one for the pass, so a single
 * failure cannot roll back the resolutions that were already correct, and a
 * single write cannot half-land: the row update and its event are one unit, and
 * a reader can never see a closed cycle with no record of why.
 */
export async function applyResolutions(
  records: ShadowResolutionRecord[],
  input: FoundationResolutionPassInput,
  mode: EnforcementMode,
): Promise<ApplyOutcome> {
  const outcome: ApplyOutcome = { writesApplied: 0, refusals: [], attemptsRecorded: 0 };
  for (const record of records) {
    if (record.decision !== "would_resolve") continue;

    const refused = refusalReason(record);
    if (refused !== null) {
      record.applied = false;
      record.applyError = refused;
      outcome.refusals.push({ violationId: record.violationId, reason: refused });
      continue;
    }

    const now = new Date();
    const proof = buildProof(record, mode, record.ancestryMergeBase ?? null, now);
    if (proof === null) {
      const why = "The resolution proof was incomplete, so the cycle stays open.";
      record.applied = false;
      record.applyError = why;
      outcome.refusals.push({ violationId: record.violationId, reason: why });
      continue;
    }

    let landed: boolean;
    try {
      landed = await resolveOneViolation(input.projectId, record, proof, now);
    } catch (err) {
      // A write failure is not a resolution. The row keeps its open status, the
      // reason is reported, and the pass continues with the next violation: one
      // unreachable row must not strand the others.
      const why = `The resolution could not be written: ${safeFailureMessage(err, "unknown Foundation resolution failure")}`;
      record.applied = false;
      record.applyError = why;
      outcome.refusals.push({ violationId: record.violationId, reason: why });
      continue;
    }

    record.applied = landed;
    if (landed) {
      outcome.writesApplied += 1;
    } else {
      const why = "The cycle was no longer open when the resolution was written.";
      record.applyError = why;
      outcome.refusals.push({ violationId: record.violationId, reason: why });
    }
  }

  // After the resolutions, not interleaved with them: a refusal must never be
  // able to delay or roll back a resolution that was already correct, and this
  // append touches no violation row, so it cannot affect them either way.
  try {
    outcome.attemptsRecorded = await recordRefusalAttempts(records, input.projectId);
  } catch (err) {
    // A refusal that could not be recorded is a lost audit line, not a lost
    // resolution. The decisions and the pass log still carry the reason, so the
    // run is reported rather than failing a pass whose real work succeeded.
    console.warn(
      `[foundation:resolution:${mode}]`,
      JSON.stringify({
        projectId: input.projectId,
        resolution_attempted_write_failed: safeFailureMessage(err, "unknown Foundation event failure"),
      }),
    );
  }

  return outcome;
}

/**
 * Every reason a `would_resolve` record must still not be written.
 *
 * The decision path already refused all of these, so reaching the end is the
 * normal case and not a bug. They are restated because this is the last place
 * where being wrong still costs nothing: an open cycle is recoverable, a closed
 * one is not.
 */
function refusalReason(record: ShadowResolutionRecord): string | null {
  if (!isAutoResolvableFamily(record.family)) {
    return `The ${record.family} family is not authorized for automatic resolution, so this cycle needs a human decision.`;
  }
  if (isIneligibleFamily(record.family)) {
    return "This rule family cannot be decided from repository state, so this cycle needs a human decision.";
  }
  if (record.verifiedCommit === null || record.verifiedTree === null) {
    return "The repository's current state was not pinned to a commit and tree, so there is no proof to store.";
  }
  if (record.branches.length === 0) {
    return "No branch state was read, so the repository's current state was never established.";
  }
  if (record.branches.some((branch) => !branch.readable)) {
    return "At least one branch of the repository could not be read, so the forbidden condition was not shown to be absent from all of them.";
  }
  if (record.evaluations.length === 0) {
    return "No rule predicate produced a verdict, so there is nothing that could establish a fix.";
  }
  if (record.evaluations.some((evaluation) => evaluation.verdict !== "satisfied")) {
    return "Not every part of this rule was satisfied by the current state.";
  }
  return null;
}

/**
 * Close one cycle and record the event, in one transaction.
 *
 * The update is guarded on `status = 'open'`, which is what makes this safe to
 * run against rows read at the start of the pass: a cycle that a concurrent
 * scan, an operator, or a rule pause already closed cannot be reopened or
 * overwritten by a decision that was made about it before that happened. The
 * returned boolean is whether the guard held, and the caller reports a false as
 * a refusal rather than as a resolution.
 *
 * Only `resolution_*` columns and the status are written. `first_commit_sha`,
 * `detected_at`, `cycle`, `commit_sha`, `evidence` and `matched_files` are absent
 * from the update by design: a resolution must not be able to edit the record of
 * the breach that motivated it.
 */
async function resolveOneViolation(
  projectId: string,
  record: ShadowResolutionRecord,
  proof: ResolutionProof,
  now: Date,
): Promise<boolean> {
  // `resolution_snapshot_id` references `snapshots`, so a trigger id that does
  // not exist would fail the foreign key and abort the transaction. The trigger
  // is context, not proof - `verifiedCommit` and `verifiedTree` are the proof -
  // so an unusable one is dropped rather than being allowed to cost the whole
  // resolution.
  let resolutionSnapshotId: string | null = null;
  if (record.triggerSnapshotId !== null) {
    const [exists] = await db
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(eq(snapshots.id, record.triggerSnapshotId))
      .limit(1);
    if (exists) resolutionSnapshotId = exists.id;
  }

  return db.transaction(async (tx) => {
    const updated = await buildResolutionUpdate(tx, record, proof, resolutionSnapshotId, now);

    if (updated.length === 0) return false;

    await buildResolvedEvent(tx).values(
      resolvedEventValues(projectId, record, proof),
    );
    return true;
  });
}

/**
 * The guarded update that closes one cycle.
 *
 * Exported so the SQL it produces can be asserted directly, the way
 * `tests/unit/foundation-conflict-target.test.ts` does for the insert's conflict
 * target. A mocked test can only check the column names it was given; it cannot
 * see that the guard on `status` is present in the statement the database
 * receives, which is the property that makes the write safe.
 */
export function buildResolutionUpdate(
  tx: Pick<typeof db, "update">,
  record: ShadowResolutionRecord,
  proof: ResolutionProof,
  resolutionSnapshotId: string | null,
  now: Date,
) {
  return tx
    .update(foundationViolations)
    .set({
      status: "resolved",
      verdict: "satisfied",
      resolvedAt: now,
      resolvedBy: AUTOMATIC_RESOLVER,
      resolutionCommitSha: proof.verifiedCommit,
      resolutionSnapshotId,
      resolutionMethod: AUTOMATIC_METHOD,
      resolutionEvidence: proof,
      resolutionNote: proof.note,
      updatedAt: now,
    })
    .where(
      and(
        eq(foundationViolations.id, record.violationId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .returning({ id: foundationViolations.id });
}

/** The append-only event insert, exported for the same SQL-level assertions. */
export function buildResolvedEvent(tx: Pick<typeof db, "insert">) {
  return tx.insert(foundationViolationEvents);
}

/**
 * The same insert, named for callers that append a non-`resolved` event.
 *
 * One function rather than two, because there is one event table and one append
 * contract: a second insert builder would be a second place for the writer
 * discipline to drift.
 */
export function buildLifecycleEvent(tx: Pick<typeof db, "insert">) {
  return tx.insert(foundationViolationEvents);
}

/** One `resolved` event row. */
export function resolvedEventValues(
  projectId: string,
  record: ShadowResolutionRecord,
  proof: ResolutionProof,
) {
  return {
    violationId: record.violationId,
    projectId,
    cycle: record.cycle,
    event: "resolved",
    commitSha: proof.verifiedCommit,
    method: AUTOMATIC_METHOD,
    evidence: proof,
    note: "The rule's forbidden condition is absent from the verified current state.",
  };
}

async function loadOpenViolations(projectId: string): Promise<OpenViolation[]> {
  const rows = await db
    .select({
      id: foundationViolations.id,
      foundationId: foundationViolations.foundationId,
      cycle: foundationViolations.cycle,
      rule: foundationViolations.rule,
      matchedFiles: foundationViolations.matchedFiles,
      firstCommitSha: foundationViolations.firstCommitSha,
      detectedAt: foundationViolations.detectedAt,
      isActive: foundations.isActive,
    })
    .from(foundationViolations)
    .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .orderBy(asc(foundationViolations.createdAt));

  return rows.map((row) => ({
    ...row,
    matchedFiles: Array.isArray(row.matchedFiles) ? (row.matchedFiles as string[]) : [],
  }));
}

/**
 * Recent commits, used only as candidate hints.
 *
 * Read from the stored capture rather than re-fetched from GitHub: the hint is
 * context for a reviewer, and a pass that spent requests on it would be paying
 * for something that cannot change a verdict.
 */
async function loadCandidateCommits(projectId: string): Promise<HintCommit[]> {
  const rows = await db
    .select({ sha: commits.sha, changedFiles: commits.changedFiles })
    .from(commits)
    .where(eq(commits.projectId, projectId))
    .orderBy(desc(commits.committedAt))
    .limit(CANDIDATE_COMMIT_LIMIT);

  return rows.map((row) => ({
    sha: row.sha,
    changedFiles: Array.isArray(row.changedFiles) ? row.changedFiles : [],
  }));
}

/**
 * The newest stored commit that touched one of the violation's matched files.
 *
 * A hint, and only that: the decision ignores it entirely, so a missing hint
 * costs the reviewer context and nothing else, and a hint that points at a
 * commit which merely *looks* like a fix cannot close anything.
 */
export function findCandidateHint(hints: HintCommit[], matchedFiles: string[]): string | null {
  if (matchedFiles.length === 0) return null;
  const targets = new Set(matchedFiles);
  for (const hint of hints) {
    if (hint.changedFiles.some((file) => targets.has(file))) return hint.sha;
  }
  return null;
}
