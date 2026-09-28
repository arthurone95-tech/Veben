"use server";

import { and, count, desc, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commits, foundations, foundationViolations, snapshots } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";

export interface FoundationRuleRow {
  id: string;
  rule: string;
  isActive: boolean;
  createdAt: string;
}

export interface FoundationRulesView {
  rules: FoundationRuleRow[];
  openViolations: number;
}

type FoundationErrorCode = "unauthorized" | "invalid" | "not_found";

type FoundationResult = { ok: true } | { ok: false; code: FoundationErrorCode; error: string };

/** One open Foundation violation as rendered by the dedicated list page. */
export interface FoundationViolationListRow {
  id: string;
  rule: string;
  verdict: string;
  method: string;
  summary: string;
  matchedFiles: string[];
  commitSha: string | null;
  commitMessage: string | null;
  createdAt: string;
}

/**
 * What the violations page is allowed to claim.
 *
 * The previous shape was `row[]`, where "no rows" had to mean both "every rule
 * holds" and "this project was never scanned" and "you cannot see this project"
 * - so an unscanned or unauthorized project rendered as a clean Foundation.
 * Each state below is a claim Veben can actually back up:
 *
 *   unauthorized  no access; nothing is asserted about the project
 *   no_rules      no Foundation rule applies, so there is nothing to assert
 *   unscanned     rules apply but the project has never been captured
 *   clean         a capture exists and no active rule has an open breach
 *   violations    the open breaches of active rules
 *
 * Resuming a paused rule is not a state here: Veben cannot yet prove a scan
 * ran after the resume, so a resumed rule's parked breach returns with the next
 * capture rather than being asserted resolved (Group B).
 */
export type FoundationViolationsPageResult =
  | { state: "unauthorized" }
  | { state: "no_rules"; pausedRules: number }
  | { state: "unscanned"; activeRules: number; pausedRules: number }
  | { state: "clean"; activeRules: number; pausedRules: number; parkedByPausedRules: number }
  | {
      state: "violations";
      activeRules: number;
      pausedRules: number;
      parkedByPausedRules: number;
      violations: FoundationViolationListRow[];
    };

/**
 * Dedicated Foundation Violations page: every open violation of the project's
 * active rules, uncapped. Project-scoped and authorized exactly like the
 * dashboard read, so changing the project id in the URL can never surface
 * another project's rows.
 *
 * A paused rule's open breach is parked and excluded here: pausing means "stop
 * telling me", not "this was resolved" (docs/20 Group A step 6). The count of
 * parked breaches is returned so the page can disclose that they are being held
 * rather than dropped silently.
 */
export async function getFoundationViolationsPageAction(
  projectId: string,
): Promise<FoundationViolationsPageResult> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { state: "unauthorized" };

  const [ruleCountRows, pausedCountRows, snapshotRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(foundations)
      .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, true))),
    db
      .select({ value: count() })
      .from(foundations)
      .where(and(eq(foundations.projectId, projectId), eq(foundations.isActive, false))),
    db
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(eq(snapshots.projectId, projectId))
      .limit(1),
  ]);

  const activeRules = Number(ruleCountRows[0]?.value ?? 0);
  const pausedRules = Number(pausedCountRows[0]?.value ?? 0);
  if (activeRules === 0) return { state: "no_rules", pausedRules };

  // A rule with no scan behind it has never been checked, so the page must not
  // present it as holding. `scanFoundationSafely` only runs from capture and
  // sync, both of which write a snapshot.
  if (snapshotRows.length === 0) return { state: "unscanned", activeRules, pausedRules };

  const rows = await db
    .select({
      id: foundationViolations.id,
      rule: foundationViolations.rule,
      verdict: foundationViolations.verdict,
      method: foundationViolations.method,
      summary: foundationViolations.summary,
      matchedFiles: foundationViolations.matchedFiles,
      commitSha: foundationViolations.commitSha,
      commitMessage: commits.message,
      createdAt: foundationViolations.createdAt,
      isActive: foundations.isActive,
    })
    .from(foundationViolations)
    .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
    .leftJoin(
      commits,
      and(
        eq(commits.sha, foundationViolations.commitSha),
        eq(commits.projectId, foundationViolations.projectId),
      ),
    )
    .where(
      and(
        eq(foundationViolations.projectId, projectId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .orderBy(desc(foundationViolations.createdAt));

  const violations = rows
    // `foundation_id` is null only for superseded rows, which are not `open`.
    .filter((r) => r.isActive === true || r.isActive === null)
    .map((r) => ({
      id: r.id,
      rule: r.rule,
      verdict: r.verdict,
      method: r.method,
      summary: r.summary ?? "",
      matchedFiles: Array.isArray(r.matchedFiles) ? (r.matchedFiles as string[]) : [],
      commitSha: r.commitSha || null,
      commitMessage: r.commitMessage || null,
      createdAt: r.createdAt.toISOString(),
    }));

  const parkedByPausedRules = rows.length - violations.length;

  // Paused breaches stay undisclosed only in the sense that they are not listed
  // as active-rule violations; the count travels with the clean state too, so a
  // paused breach can never be hidden behind "no open breaches".
  if (violations.length === 0) return { state: "clean", activeRules, pausedRules, parkedByPausedRules };
  return { state: "violations", activeRules, pausedRules, parkedByPausedRules, violations };
}

/** Blueprint page: rule list + open violation count (docs/16 §2). */
export async function getFoundationRulesAction(projectId: string): Promise<FoundationRulesView> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { rules: [], openViolations: 0 };

  const [ruleRows, violationRows] = await Promise.all([
    db
      .select()
      .from(foundations)
      .where(eq(foundations.projectId, projectId))
      .orderBy(desc(foundations.createdAt)),
    db
      .select({ id: foundationViolations.id })
      .from(foundationViolations)
      .leftJoin(foundations, eq(foundations.id, foundationViolations.foundationId))
      .where(
        and(
          eq(foundationViolations.projectId, projectId),
          eq(foundationViolations.status, "open"),
          // A paused rule's breach is parked, so it is not an open violation
          // for the count next to the rule list (docs/20 Group A step 6).
          or(eq(foundations.isActive, true), isNull(foundationViolations.foundationId)),
        ),
      )
      .limit(100),
  ]);

  return {
    rules: ruleRows.map((r) => ({
      id: r.id,
      rule: r.rule,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
    })),
    openViolations: violationRows.length,
  };
}

/** Blueprint page: add a Foundation rule (docs/16 §2). */
export async function addFoundationRuleAction(
  projectId: string,
  rule: string,
): Promise<FoundationResult> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  const trimmed = typeof rule === "string" ? rule.trim() : "";
  if (trimmed.length < 3) {
    return { ok: false, code: "invalid", error: "Rule is too short." };
  }

  await db.insert(foundations).values({ projectId, rule: trimmed });
  await trackEvent(APP_EVENTS.FOUNDATION_RULE_ADDED, {}, userId);
  revalidatePaths();
  return { ok: true };
}

/** Blueprint page: activate / pause a rule without deleting it. */
export async function toggleFoundationRuleAction(
  ruleId: string,
  isActive: boolean,
): Promise<FoundationResult> {
  const userId = await requireUserId();
  const rule = (await db.select().from(foundations).where(eq(foundations.id, ruleId)).limit(1))[0];
  if (!rule) return { ok: false, code: "not_found", error: "Rule not found." };
  const access = await getProjectWithAccess(userId, rule.projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  await db.update(foundations).set({ isActive }).where(eq(foundations.id, ruleId));
  await trackEvent(APP_EVENTS.FOUNDATION_RULE_TOGGLED, { isActive }, userId);
  revalidatePaths();
  return { ok: true };
}

/**
 * Blueprint page: delete a rule. Its open violations are marked superseded
 * so the alert history stays auditable but stops surfacing.
 *
 * `foundation_id` has no `ON DELETE` action, so every remaining row of this
 * rule must be detached before the rule is deleted. Only clearing the `open`
 * rows left the `satisfied` ones referencing a rule that no longer exists, and
 * the delete itself then failed on the foreign key (docs/20 Group A step 6).
 */
export async function deleteFoundationRuleAction(ruleId: string): Promise<FoundationResult> {
  const userId = await requireUserId();
  const rule = (await db.select().from(foundations).where(eq(foundations.id, ruleId)).limit(1))[0];
  if (!rule) return { ok: false, code: "not_found", error: "Rule not found." };
  const access = await getProjectWithAccess(userId, rule.projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  await db
    .update(foundationViolations)
    .set({ status: "superseded", foundationId: null })
    .where(and(eq(foundationViolations.foundationId, ruleId), eq(foundationViolations.status, "open")));
  // Detach the non-open rows (satisfied / already superseded) so the delete
  // below cannot trip the foreign key.
  await db
    .update(foundationViolations)
    .set({ foundationId: null })
    .where(eq(foundationViolations.foundationId, ruleId));
  await db.delete(foundations).where(eq(foundations.id, ruleId));
  await trackEvent(APP_EVENTS.FOUNDATION_RULE_DELETED, {}, userId);
  revalidatePaths();
  return { ok: true };
}

function revalidatePaths() {
  revalidatePath("/blueprint");
  revalidatePath("/drift");
  revalidatePath("/drift/foundation-violations");
  revalidatePath("/as-built");
}