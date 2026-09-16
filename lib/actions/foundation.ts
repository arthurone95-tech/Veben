"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { foundations, foundationViolations } from "@/lib/db/schema";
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
      .where(
        and(
          eq(foundationViolations.projectId, projectId),
          eq(foundationViolations.status, "open"),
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
  await db.delete(foundations).where(eq(foundations.id, ruleId));
  await trackEvent(APP_EVENTS.FOUNDATION_RULE_DELETED, {}, userId);
  revalidatePaths();
  return { ok: true };
}

function revalidatePaths() {
  revalidatePath("/blueprint");
  revalidatePath("/drift");
  revalidatePath("/as-built");
}