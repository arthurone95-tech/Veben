/**
 * Foundation orchestrator (Phase 3 Foundation replacement).
 *
 * Wires the deterministic evaluators (lib/engine/foundation-evaluators.ts) to
 * the optional NVIDIA layer (lib/ai/foundation.ts) and to persistence:
 *
 *   evaluateFoundationRules -> pure evaluation (reads rules, writes nothing)
 *   scanFoundationSafely    -> flag-only evaluation + persistence + alerts
 *
 * Result model (docs driven): satisfied | violated | insufficient.
 * Deterministic-first means a rule is only "violated" when the concrete
 * signal (changed-file path / extension / message) positively supports it;
 * "insufficient" is an honest result state, never a guessed violation. The
 * optional NVIDIA model refines only "insufficient" results and its output is
 * validated before it can influence any state.
 *
 * Persistence keeps a single open violation per rule (unique partial index
 * on foundation_id WHERE status='open'). Transitions:
 *   none -> violated    INSERT an open violation, email the owner (NEW);
 *   violated -> violated  update the open row's aggregate, NO email;
 *   violated -> satisfied UPDATE status to "satisfied", NO email;
 *   *     -> insufficient leave any existing open record untouched.
 *
 * Evidence is a record of a detection, not a cache of the latest scan. Closing a
 * row never rewrites what was found: `commit_sha`, `evidence`, and the first
 * `summary` survive the transition to `satisfied` (docs/20 Group A step 5), and
 * a repeat breach only adds to the matched files and the commit list. Losing
 * the commit that proved a breach is what made a "fixed" violation
 * unauditable.
 *
 * Flag-only by contract: this module must never block the capture, sync, or
 * webhook flow that triggered it.
 */

import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { foundations, foundationViolations, projects, workspaces } from "@/lib/db/schema";
import { getUserEmailById } from "@/lib/supabase/admin";
import { sendSystemAlertEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/utils/app-url";
import { safeFailureMessage } from "@/lib/utils/safe-failure-message";
import {
  evaluateRuleDeterministic,
  type RuleEvidence,
  type RuleResult,
  type ScannableCommit,
} from "./foundation-evaluators";
import { isFoundationNvidiaConfigured, requestFoundationVerdict, resolveFoundationNvidiaConfig } from "@/lib/ai/foundation";

export type { ScannableCommit } from "./foundation-evaluators";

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
}

/** Convert a thrown failure into a safe message. Diffs, values, and
 *  credential material are never echoed; messages are capped and joined. */

/** Evaluate active rules against a set of commits. Pure — no writes. */
export async function evaluateFoundationRules(
  projectId: string,
  commits: ScannableCommit[],
  options?: { ai?: boolean },
): Promise<RuleResult[]> {
  if (commits.length === 0) return [];

  const rules = await db
    .select()
    .from(foundations)
    .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, true)))
    .orderBy(asc(foundations.createdAt));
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

/** Let the optional model refine an insufficient result; never throws. */
async function refineWithAi(base: RuleResult, foundationId: string): Promise<RuleResult> {
  try {
    const config = resolveFoundationNvidiaConfig();
    const verdict = await requestFoundationVerdict({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
      rule: base.rule,
      commits: base.evidence.commits.map((c) => ({ sha: c.sha, message: c.message, files: c.changedFiles })),
      evaluator: base.evidence.evaluator,
    });
    if (verdict.verdict === "insufficient") return base;
    return {
      ...base,
      foundationId,
      verdict: verdict.verdict,
      method: "ai",
      summary: verdict.summary,
    };
  } catch {
    return base;
  }
}

/**
 * Flag-only evaluation + persistence. Foundation scanning must never block
 * the capture, sync, or webhook flow that triggered it. Failures are still
 * reported honestly: an evaluation failure and a persistence failure are
 * kept distinct, and a violation that was detected but could not be saved is
 * never repackaged as a clean scan (docs/14 #67).
 */
export async function scanFoundationSafely(
  projectId: string,
  commits: ScannableCommit[],
  snapshotId?: string,
): Promise<FoundationScanResult> {
  // No commits means no signals at all. Reporting "0 violations" here would be
  // the exact false-clean claim this module exists to prevent, so an empty
  // window is reported as an incomplete evaluation (docs/20 Group A step 6).
  if (commits.length === 0) {
    return {
      ok: false,
      violations: 0,
      error: { phase: "evaluate", message: "no commits were available to evaluate Foundation rules" },
    };
  }

  let results: RuleResult[];
  try {
    results = await evaluateFoundationRules(projectId, commits, { ai: true });
  } catch (error) {
    return {
      ok: false,
      violations: 0,
      error: { phase: "evaluate", message: safeFailureMessage(error, "unknown Foundation failure") },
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

  if (persistError) {
    return { ok: false, violations: newlyViolated, error: persistError };
  }
  return { ok: true, violations: newlyViolated };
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
): Promise<"new" | "updated" | "closed" | "none"> {
  const row = result.evidence;

  if (result.verdict === "insufficient") return "none";

  const open = await findOpenViolation(projectId, result.foundationId);

  if (result.verdict === "violated") {
    if (open) {
      // Repeat breach of an already-open rule: keep the one row (the unique
      // index forbids a second) and widen it. `commit_sha` is deliberately not
      // in this update - it must keep naming the commit that opened the row.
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
    const inserted = await db
      .insert(foundationViolations)
      .values({
        projectId,
        foundationId: result.foundationId,
        snapshotId: snapshotId ?? null,
        commitSha: row.commitSha,
        rule: result.rule,
        status: "open",
        verdict: "violated",
        method: result.method,
        summary: result.summary,
        evidence: (row as unknown as object) ?? null,
        matchedFiles: row.matchedFiles.length > 0 ? row.matchedFiles : null,
      })
      .onConflictDoNothing()
      .returning({ id: foundationViolations.id });
    return inserted.length > 0 ? "new" : "none";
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
      actionUrl: `${getAppUrl()}/drift?project=${encodeURIComponent(projectId)}`,
      actionLabel: "Review violations",
    });
  } catch {
    // Alerting is best-effort and must never affect the scan result.
  }
}