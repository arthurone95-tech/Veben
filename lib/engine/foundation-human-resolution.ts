/**
 * Human resolution of a Foundation violation (docs/20 step 13).
 *
 * This is a *different* authority from the automatic resolver in
 * `foundation-resolution.ts`, and the difference is the whole point of the file:
 *
 *   current_state   the repository's present tree was walked and the rule's
 *                   forbidden condition was not found in it. `resolution_commit_sha`
 *                   and `resolution_snapshot_id` name the state that was checked.
 *
 *   human           an authorized person looked at the breach and decided it is
 *                   closed. Nothing was verified. `resolution_commit_sha` and
 *                   `resolution_snapshot_id` therefore stay null, because a human
 *                   did not pin a commit and writing the latest capture's id would
 *                   assert a check that never happened (docs/20 section 5.4).
 *
 * Conflating the two is the failure this file is built to prevent. A row that
 * reads `resolved_by = current_state` tells an auditor the repository was
 * inspected. A row that reads `user:<id>` tells them a person decided, and
 * nothing more. So the human path never writes the two verification columns, and
 * the test file asserts their absence at the SQL level rather than trusting the
 * code review.
 *
 * A false positive is not a different operation: it is the same write with
 * `resolution_method = 'human_dismissed'`, so "we fixed it" and "we were wrong"
 * stay distinguishable in the lifecycle log while sharing one record, one status
 * transition and one event shape. There is no dismissal status, no second table
 * and no bulk waive, because each of those would make the breach history
 * unreadable in a different way per route into it.
 *
 * The write is guarded on `status = 'open'` and `.returning`s the row, so a cycle
 * that a concurrent scan, a rule pause, an automatic resolution or another person
 * already closed is reported as a lost race rather than overwritten. Detection
 * columns are absent from the update by design: a resolution must not be able to
 * edit the record of the breach that motivated it.
 */

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { foundationViolationEvents, foundationViolations } from "@/lib/db/schema";

/** A person closed the cycle. Nothing was machine-verified. */
export const HUMAN_METHOD = "human";
/** A person judged the detection itself wrong. Same record, different fact. */
export const HUMAN_DISMISSED_METHOD = "human_dismissed";

export type HumanResolutionMethod = typeof HUMAN_METHOD | typeof HUMAN_DISMISSED_METHOD;

/**
 * The shortest reason a resolution may carry.
 *
 * A reason exists so an auditor months later can tell why a person overrode a
 * machine. One character satisfies the column and none of that, so the floor is
 * a real sentence rather than a non-empty string. It is deliberately short: the
 * requirement is that something was said, not that it was long.
 */
export const MIN_RESOLUTION_REASON_LENGTH = 10;

export interface HumanResolutionInput {
  /** The row's own project, resolved by the caller from the violation itself. */
  projectId: string;
  violationId: string;
  /** The authenticated user id, already authorized against `projectId`. */
  userId: string;
  reason: string;
  method: HumanResolutionMethod;
  now?: Date;
}

export type HumanResolutionOutcome =
  | { status: "resolved"; method: HumanResolutionMethod; resolvedAt: Date }
  | { status: "conflict" }
  | { status: "invalid_reason"; detail: string };

/**
 * What the row records as the basis of a human resolution.
 *
 * Deliberately carries no repository detail at all - no commit, no tree, no
 * path, no file content - because none of it was examined. It exists to make the
 * absence explicit and auditable: an auditor comparing this against an automatic
 * proof sees a different shape, and can tell at a glance that no verification
 * happened rather than having to infer it from two null columns.
 */
export interface HumanResolutionEvidence {
  /** `human` or `human_dismissed`, so a dismissal is readable without the note. */
  method: HumanResolutionMethod;
  /** The authenticated user id, already in the `user:<id>` shape used by `resolved_by`. */
  resolvedBy: string;
  /** Length only. The reason itself lives in `resolution_note`, untruncated. */
  reasonLength: number;
  decidedAt: string;
}

export function buildHumanResolutionEvidence(
  method: HumanResolutionMethod,
  userId: string,
  reason: string,
  now: Date,
): HumanResolutionEvidence {
  return {
    method,
    resolvedBy: `user:${userId}`,
    reasonLength: reason.length,
    decidedAt: now.toISOString(),
  };
}

/** The `resolved_by` value for a human resolution. Never the automatic resolver. */
export function humanResolver(userId: string): string {
  return `user:${userId}`;
}

/**
 * Validate and normalise the required reason.
 *
 * A missing, non-string, or too-short reason is refused before any write is
 * attempted, because a resolution without a reason is unauditable and there is
 * no partial state worth keeping: the row stays open, which is the safe
 * outcome, and nothing is written to undo.
 */
export function normalizeResolutionReason(reason: unknown): { ok: true; value: string } | { ok: false; detail: string } {
  if (typeof reason !== "string") return { ok: false, detail: "A reason is required." };
  const trimmed = reason.trim();
  if (trimmed.length === 0) return { ok: false, detail: "A reason is required." };
  if (trimmed.length < MIN_RESOLUTION_REASON_LENGTH) {
    return {
      ok: false,
      detail: `A reason must be at least ${MIN_RESOLUTION_REASON_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

/**
 * The guarded update that closes one cycle by human decision.
 *
 * Exported for the same reason `buildResolutionUpdate` is: a mocked test can
 * check which columns were handed to Drizzle, but only the rendered statement
 * shows the `status = 'open'` guard, the `.returning`, and the absence of every
 * detection column and of the two verification columns.
 */
export function buildHumanResolutionUpdate(
  tx: Pick<typeof db, "update">,
  input: HumanResolutionInput,
  evidence: HumanResolutionEvidence,
  now: Date,
) {
  return tx
    .update(foundationViolations)
    .set({
      // `resolved`, never `satisfied`. `satisfied` is the detection path's name
      // for "the scan no longer sees the breach" and carries no proof; a human
      // closure is a different fact and must not borrow the weaker word.
      status: "resolved",
      // `verdict` is deliberately untouched. It is the detection record, and a
      // person closing a cycle says nothing new about what the scan found, so
      // the breach still reads as `violated` on a resolved row.
      resolvedAt: now,
      resolvedBy: humanResolver(input.userId),
      resolutionMethod: input.method,
      resolutionEvidence: evidence,
      resolutionNote: input.reason,
      updatedAt: now,
      // `resolution_commit_sha` and `resolution_snapshot_id` are absent, not
      // nulled: writing null would be a second, weaker statement of the same
      // absence, and `resolution_evidence` is where a human resolution records
      // that no repository state was examined.
    })
    .where(
      and(
        eq(foundationViolations.id, input.violationId),
        // Re-stated from the row, so a caller that mixed up ids cannot update
        // another project's violation even if authorization were bypassed.
        eq(foundationViolations.projectId, input.projectId),
        eq(foundationViolations.status, "open"),
      ),
    )
    .returning({ id: foundationViolations.id });
}

/** The append-only event insert, exported for SQL-level assertions. */
export function buildLifecycleEvent(tx: Pick<typeof db, "insert">) {
  return tx.insert(foundationViolationEvents);
}

/** One `resolved` event for a human resolution. */
export function humanResolvedEventValues(
  projectId: string,
  violationId: string,
  cycle: number,
  method: HumanResolutionMethod,
  reason: string,
  evidence: HumanResolutionEvidence,
) {
  return {
    violationId,
    projectId,
    cycle,
    event: "resolved",
    // No commit: a human decision was not made about a commit, and naming the
    // latest one would imply the state it points at had been checked.
    commitSha: null,
    method,
    evidence,
    note: reason,
  };
}

/**
 * Close one cycle by human decision, and record it, in one transaction.
 *
 * The update and the event are one unit. A row that closed with no record of who
 * closed it or why is exactly the unauditable state this system exists to
 * prevent, so a failure to append rolls the closure back rather than leaving a
 * silent resolution behind.
 */
export async function resolveViolationByHuman(
  input: HumanResolutionInput & { cycle: number },
): Promise<HumanResolutionOutcome> {
  const reason = normalizeResolutionReason(input.reason);
  if (!reason.ok) return { status: "invalid_reason", detail: reason.detail };

  const now = input.now ?? new Date();
  const evidence = buildHumanResolutionEvidence(input.method, input.userId, reason.value, now);

  return db.transaction(async (tx) => {
    const updated = await buildHumanResolutionUpdate(
      tx,
      { ...input, reason: reason.value },
      evidence,
      now,
    );
    if (updated.length === 0) return { status: "conflict" as const };

    await buildLifecycleEvent(tx).values(
      humanResolvedEventValues(input.projectId, input.violationId, input.cycle, input.method, reason.value, evidence),
    );
    return { status: "resolved" as const, method: input.method, resolvedAt: now };
  });
}
