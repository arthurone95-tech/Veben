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
 *   violated -> violated  update its evidence, NO email;
 *   violated -> satisfied UPDATE status to "satisfied", NO email;
 *   *     -> insufficient leave any existing open record untouched.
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
import {
  evaluateRuleDeterministic,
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
function safeFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/\s+/g, " ")
      .replace(/\bBearer\s+[A-Za-z0-9._\-=]+/gi, "Bearer [REDACTED]")
      .trim()
      .slice(0, 200) || "unknown Foundation failure"
  );
}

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
      if (useAi && base.verdict === "insufficient") {
        return refineWithAi(base, rule.id);
      }
      return base;
    }),
  );
  return results;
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
  let results: RuleResult[];
  try {
    results = await evaluateFoundationRules(projectId, commits, { ai: true });
  } catch (error) {
    return {
      ok: false,
      violations: 0,
      error: { phase: "evaluate", message: safeFailureMessage(error) },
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
      persistError ??= { phase: "persist", message: safeFailureMessage(error) };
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

/** Apply the rule result to the violations table. Returns how it landed. */
async function persistResult(
  projectId: string,
  result: RuleResult,
  snapshotId?: string,
): Promise<"new" | "updated" | "closed" | "none"> {
  const row = result.evidence;
  const values = {
    rule: result.rule,
    verdict: result.verdict,
    method: result.method,
    summary: result.summary,
    evidence: (row as unknown as object) ?? null,
    matchedFiles: row.matchedFiles.length > 0 ? row.matchedFiles : null,
    snapshotId: snapshotId ?? null,
    updatedAt: new Date(),
  } as const;

  if (result.verdict === "insufficient") return "none";

  const open = await findOpenViolation(projectId, result.foundationId);

  if (result.verdict === "violated") {
    if (open) {
      await db
        .update(foundationViolations)
        .set({ ...values, commitSha: row.commitSha })
        .where(eq(foundationViolations.id, open.id));
      return "updated";
    }
    const inserted = await db
      .insert(foundationViolations)
      .values({
        projectId,
        foundationId: result.foundationId,
        snapshotId: values.snapshotId,
        commitSha: row.commitSha,
        rule: result.rule,
        status: "open",
        verdict: "violated",
        method: result.method,
        summary: values.summary,
        evidence: values.evidence,
        matchedFiles: values.matchedFiles,
      })
      .onConflictDoNothing()
      .returning({ id: foundationViolations.id });
    return inserted.length > 0 ? "new" : "none";
  }

  // satisfied
  if (open) {
    await db
      .update(foundationViolations)
      .set({ ...values, status: "satisfied", commitSha: row.commitSha })
      .where(eq(foundationViolations.id, open.id));
    return "closed";
  }
  return "none";
}

async function findOpenViolation(projectId: string, foundationId: string) {
  const rows = await db
    .select({ id: foundationViolations.id })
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