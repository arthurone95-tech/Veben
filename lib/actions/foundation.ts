"use server";

import { and, count, desc, eq, isNull, ne, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { commits, connectorCredentials, foundations, foundationViolationEvents, foundationViolations, projects, snapshots } from "@/lib/db/schema";
import { requireUserId } from "./auth";
import { getProjectWithAccess } from "@/lib/db/access";
import { trackEvent } from "@/lib/analytics/server";
import { APP_EVENTS } from "@/lib/analytics/events";
import { decryptSecret } from "@/lib/connectors/credentials";
import { GitHubRepoUrlSchema } from "@/lib/connectors/schemas";
import { fetchGitHubCommitDetail } from "@/lib/connectors/github";
import {
  resolveResolutionMode,
  runFoundationResolutionPass,
  type FoundationResolutionPassResult,
  type ShadowResolutionRecord,
} from "@/lib/engine/foundation-resolution";
import {
  resolveViolationByHuman,
  type HumanResolutionMethod,
} from "@/lib/engine/foundation-human-resolution";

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

/**
 * The three recorded ways a cycle can be closed, plus the absence of one.
 *
 * `resolution_method` is the only authority for what a resolution means. It is
 * read here and nowhere else in the UI, because `verdict` cannot carry that
 * meaning: the automatic resolver sets `satisfied` (`foundation-resolution.ts`
 * buildResolutionUpdate), the legacy detection-path close also sets `satisfied`
 * with no proof at all (`foundation.ts`), and a human resolution deliberately
 * leaves `verdict` reading `violated`. A UI that inferred "verified" from
 * `verdict` would call a proofless legacy closure a verified resolution.
 */
export type FoundationResolutionMethodView = "current_state" | "human" | "human_dismissed";

/** Narrow an arbitrary stored value to a method the UI knows how to describe. */
function toResolutionMethod(value: unknown): FoundationResolutionMethodView | null {
  return value === "current_state" || value === "human" || value === "human_dismissed" ? value : null;
}

/**
 * What the automatic resolver proved, as a bounded list the UI can render.
 *
 * Extracted field by field rather than handed to the client as the raw
 * `resolution_evidence` jsonb: the stored proof is an internal structure, and a
 * projection makes it impossible for an added field to start reaching the
 * browser unexamined.
 */
export interface FoundationAutomaticProofView {
  mode: string | null;
  ref: string | null;
  verifiedCommit: string | null;
  verifiedTree: string | null;
  ancestry: string | null;
  detectionCommitSha: string | null;
  pathsExamined: number | null;
  /** Bounded by the writer to `MAX_PROOF_PATHS`; re-bounded here. */
  pathsSample: string[];
  contentReads: number | null;
  note: string | null;
  decidedAt: string | null;
}

/** How a person closed a cycle: who, when, and how much they said. */
export interface FoundationHumanProofView {
  resolvedBy: string | null;
  reasonLength: number | null;
  decidedAt: string | null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function strList(value: unknown, cap: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.length > 0).slice(0, cap);
}

function readObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The automatic proof, or null when the stored evidence is not that shape.
 *
 * Returning null rather than a half-filled object is deliberate: a row whose
 * proof cannot be read must be presented as "no proof could be read", which is
 * different from a proof with missing optional fields.
 */
function toAutomaticProof(value: unknown): FoundationAutomaticProofView | null {
  const proof = readObject(value);
  if (!proof) return null;
  return {
    mode: str(proof.mode),
    ref: str(proof.ref),
    verifiedCommit: str(proof.verifiedCommit),
    verifiedTree: str(proof.verifiedTree),
    ancestry: str(proof.ancestry),
    detectionCommitSha: str(proof.detectionCommitSha),
    pathsExamined: num(proof.pathsExamined),
    pathsSample: strList(proof.pathsSample, 20),
    contentReads: num(proof.contentReads),
    note: str(proof.note),
    decidedAt: str(proof.decidedAt),
  };
}

/** The human evidence, or null when it is not that shape. */
function toHumanProof(value: unknown): FoundationHumanProofView | null {
  const proof = readObject(value);
  if (!proof) return null;
  return {
    resolvedBy: str(proof.resolvedBy),
    reasonLength: num(proof.reasonLength),
    decidedAt: str(proof.decidedAt),
  };
}

/**
 * The detection record: what the scan found, which a resolution never edits.
 *
 * Rendered in its own block, separate from the resolution block, because the two
 * answer different questions. The detection columns are written once by the scan
 * and a human resolution deliberately leaves every one of them untouched
 * (`foundation-human-resolution.ts`), so merging the two would imply a person
 * re-established the detection.
 */
export interface FoundationDetectionView {
  /** `deterministic` or `ai`. */
  method: string | null;
  verdict: string | null;
  summary: string | null;
  matchedFiles: string[];
  detectedAt: string | null;
  /** The commit that first breached the rule. Not the latest observed commit. */
  firstCommitSha: string | null;
  latestCommitSha: string | null;
  /** Message of the latest observed commit, when the project has that commit. */
  latestCommitMessage: string | null;
  /** Bounded sample of the paths the evaluator actually examined. */
  examinedPaths: string[];
}

/** The resolution record. Present only when a cycle carries resolution proof. */
export interface FoundationResolutionView {
  method: FoundationResolutionMethodView;
  resolvedBy: string | null;
  resolvedAt: string | null;
  note: string | null;
  /** The commit whose tree was verified. Always null for a human decision. */
  resolutionCommitSha: string | null;
  automaticProof: FoundationAutomaticProofView | null;
  humanProof: FoundationHumanProofView | null;
}

/**
 * One Foundation breach cycle as rendered by the dedicated list page.
 *
 * Phase 14 widened this from the detection-only nine fields. Everything added is
 * nullable because absence is meaningful and is recorded as absence: a cycle
 * that was never resolved has no resolution, and a row that predates the
 * lifecycle migration has no detection anchor.
 */
export interface FoundationViolationListRow {
  id: string;
  rule: string;
  /** `open` | `resolved` | `superseded` | `satisfied`. */
  status: string;
  /** Which breach of this rule this row is, counted per rule from 1. */
  cycle: number;
  /** False once the rule is paused; null once the rule row was deleted. */
  isRuleActive: boolean | null;
  createdAt: string;
  detection: FoundationDetectionView;
  /** Null unless the cycle carries resolution proof. */
  resolution: FoundationResolutionView | null;
}

/** The database row shape both cycle readers select. */
interface FoundationCycleDbRow {
  id: string;
  rule: string;
  status: string;
  cycle: number;
  verdict: string | null;
  method: string | null;
  summary: string | null;
  matchedFiles: unknown;
  evidence: unknown;
  commitSha: string | null;
  firstCommitSha: string | null;
  latestCommitSha: string | null;
  detectedAt: Date | null;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  resolutionMethod: string | null;
  resolutionCommitSha: string | null;
  resolutionNote: string | null;
  resolutionEvidence: unknown;
  commitMessage: string | null;
  createdAt: Date;
  isActive: boolean | null;
}

function iso(value: Date | null | undefined): string | null {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : null;
}

/**
 * Project one stored row into the view the page renders.
 *
 * Shared by the open list and the closed-cycle list so a cycle cannot be
 * described one way while open and another way once closed. Absence stays
 * absence throughout: a null column becomes null, never a default that would
 * read as a recorded fact.
 */
function toCycleRow(row: FoundationCycleDbRow): FoundationViolationListRow {
  return {
    id: row.id,
    rule: row.rule,
    status: row.status,
    cycle: typeof row.cycle === "number" ? row.cycle : 1,
    isRuleActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    detection: {
      method: row.method || null,
      verdict: row.verdict || null,
      summary: row.summary || null,
      matchedFiles: strList(row.matchedFiles, 20),
      detectedAt: iso(row.detectedAt),
      firstCommitSha: row.firstCommitSha || null,
      latestCommitSha: row.latestCommitSha || null,
      latestCommitMessage: row.commitMessage || null,
      examinedPaths: strList(readObject(row.evidence)?.examinedPaths, 20),
    },
    resolution: toResolutionView(row),
  };
}

/**
 * The resolution record of one stored row, or null when it carries none.
 *
 * Shared by the list readers and the Inspect read so a closed cycle is described
 * identically wherever it is opened. A row whose method is not one the UI knows
 * is presented as carrying no resolution, rather than being guessed at from
 * `verdict`.
 */
function toResolutionView(
  row: Pick<
    FoundationCycleDbRow,
    "resolutionMethod" | "resolvedBy" | "resolvedAt" | "resolutionNote" | "resolutionCommitSha" | "resolutionEvidence"
  >,
): FoundationResolutionView | null {
  const method = toResolutionMethod(row.resolutionMethod);
  if (method === null) return null;
  return {
    method,
    resolvedBy: row.resolvedBy || null,
    resolvedAt: iso(row.resolvedAt),
    note: row.resolutionNote || null,
    resolutionCommitSha: row.resolutionCommitSha || null,
    automaticProof: method === "current_state" ? toAutomaticProof(row.resolutionEvidence) : null,
    humanProof: method === "current_state" ? null : toHumanProof(row.resolutionEvidence),
  };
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
      .where(and(eq(snapshots.projectId, projectId), eq(snapshots.source, "production")))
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
      status: foundationViolations.status,
      cycle: foundationViolations.cycle,
      verdict: foundationViolations.verdict,
      method: foundationViolations.method,
      summary: foundationViolations.summary,
      matchedFiles: foundationViolations.matchedFiles,
      evidence: foundationViolations.evidence,
      commitSha: foundationViolations.commitSha,
      firstCommitSha: foundationViolations.firstCommitSha,
      latestCommitSha: foundationViolations.latestCommitSha,
      detectedAt: foundationViolations.detectedAt,
      resolvedAt: foundationViolations.resolvedAt,
      resolvedBy: foundationViolations.resolvedBy,
      resolutionMethod: foundationViolations.resolutionMethod,
      resolutionCommitSha: foundationViolations.resolutionCommitSha,
      resolutionNote: foundationViolations.resolutionNote,
      resolutionEvidence: foundationViolations.resolutionEvidence,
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
    .map((r) => toCycleRow(r));

  const parkedByPausedRules = rows.length - violations.length;

  // Paused breaches stay undisclosed only in the sense that they are not listed
  // as active-rule violations; the count travels with the clean state too, so a
  // paused breach can never be hidden behind "no open breaches".
  if (violations.length === 0) return { state: "clean", activeRules, pausedRules, parkedByPausedRules };
  return { state: "violations", activeRules, pausedRules, parkedByPausedRules, violations };
}

/** How many closed cycles the page holds at once before disclosing a truncation. */
const CLOSED_CYCLES_LIMIT = 100;

/**
 * What the closed-cycle list is allowed to claim.
 *
 * Deliberately not a compliance claim. `none` means "no cycle of this project
 * has been closed", which is compatible with a project that was never scanned,
 * has no rules, or holds only open breaches; it is never rendered as the
 * Foundation holding. The five honest states for *that* question stay in
 * `FoundationViolationsPageResult`, which is unchanged.
 */
export type FoundationClosedCyclesResult =
  | { state: "unauthorized" }
  | { state: "none" }
  | { state: "cycles"; cycles: FoundationViolationListRow[]; truncated: boolean };

/**
 * Every closed breach cycle of the project, newest first: resolved, superseded
 * by a rule deletion, and the proofless `satisfied` closure the detection path
 * still writes.
 *
 * A separate reader rather than a filter on the violations page action, for two
 * reasons. The open action's five states are a compliance claim and adding a
 * status parameter would let "no rows" mean "clean" for a filter that was never
 * a compliance question; and a closed cycle must be readable for a rule that no
 * longer exists at all, which the open action's active-rule join deliberately
 * excludes. The active-rule exclusion is therefore not applied here, and a
 * paused rule's resolved breach stays in history rather than disappearing.
 *
 * Capped, and the cap is disclosed rather than implied: a project with more
 * closed cycles than the page holds is told so instead of being shown a
 * complete-looking list.
 */
export async function getFoundationClosedCyclesAction(
  projectId: string,
): Promise<FoundationClosedCyclesResult> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { state: "unauthorized" };

  const rows = await db
    .select({
      id: foundationViolations.id,
      rule: foundationViolations.rule,
      status: foundationViolations.status,
      cycle: foundationViolations.cycle,
      verdict: foundationViolations.verdict,
      method: foundationViolations.method,
      summary: foundationViolations.summary,
      matchedFiles: foundationViolations.matchedFiles,
      evidence: foundationViolations.evidence,
      commitSha: foundationViolations.commitSha,
      firstCommitSha: foundationViolations.firstCommitSha,
      latestCommitSha: foundationViolations.latestCommitSha,
      detectedAt: foundationViolations.detectedAt,
      resolvedAt: foundationViolations.resolvedAt,
      resolvedBy: foundationViolations.resolvedBy,
      resolutionMethod: foundationViolations.resolutionMethod,
      resolutionCommitSha: foundationViolations.resolutionCommitSha,
      resolutionNote: foundationViolations.resolutionNote,
      resolutionEvidence: foundationViolations.resolutionEvidence,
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
        // Everything that is not currently open. Written as a negative status
        // filter so a future status is included here rather than silently
        // dropped from the audit surface.
        ne(foundationViolations.status, "open"),
      ),
    )
    .orderBy(desc(foundationViolations.createdAt))
    .limit(CLOSED_CYCLES_LIMIT + 1);

  if (rows.length === 0) return { state: "none" };
  const truncated = rows.length > CLOSED_CYCLES_LIMIT;
  return {
    state: "cycles",
    cycles: (truncated ? rows.slice(0, CLOSED_CYCLES_LIMIT) : rows).map((r) => toCycleRow(r)),
    truncated,
  };
}

/** One recorded lifecycle transition, as rendered by the cycle trail. */
export interface FoundationLifecycleEventView {
  id: string;
  cycle: number;
  event: FoundationLifecycleEventKind;
  method: string | null;
  note: string | null;
  commitSha: string | null;
  createdAt: string;
}

/**
 * The five events the writers can append.
 *
 * Narrowed rather than passed through: an event value the UI has no meaning for
 * is rendered as unknown rather than coerced into the nearest known one, because
 * `resolution_attempted` and `reopened` in particular must never be displayed as
 * a resolution.
 */
export type FoundationLifecycleEventKind =
  | "detected"
  | "resolution_attempted"
  | "resolved"
  | "reopened"
  | "superseded"
  | "unknown";

function toLifecycleEvent(value: unknown): FoundationLifecycleEventKind {
  return value === "detected" ||
    value === "resolution_attempted" ||
    value === "resolved" ||
    value === "reopened" ||
    value === "superseded"
    ? value
    : "unknown";
}

export type FoundationLifecycleResult =
  | { state: "unauthorized" }
  | { state: "none" }
  | { state: "events"; events: FoundationLifecycleEventView[] };

/**
 * The append-only lifecycle trail of one breach cycle, oldest first.
 *
 * The violation's own project is the authorization subject, never a
 * caller-supplied one: the row is read to learn which project owns the cycle,
 * access is checked against that project, and only then are its events read. A
 * caller who guessed another project's violation id is told `unauthorized` and
 * receives no event at all, exactly as `resolveFoundationViolationAction` does.
 *
 * `evidence` is deliberately not returned. It is the raw detection record and
 * the raw resolution proof as jsonb; the cycle view already projects both into
 * bounded, named fields, so the trail carries only the human-readable note and
 * the identifiers. No repository content is stored in this table in any case.
 */
export async function getFoundationLifecycleAction(
  violationId: string,
): Promise<FoundationLifecycleResult> {
  const userId = await requireUserId();

  const [row] = await db
    .select({ id: foundationViolations.id, projectId: foundationViolations.projectId })
    .from(foundationViolations)
    .where(eq(foundationViolations.id, violationId))
    .limit(1);
  if (!row) return { state: "unauthorized" };

  const access = await getProjectWithAccess(userId, row.projectId);
  if (!access) return { state: "unauthorized" };

  const rows = await db
    .select({
      id: foundationViolationEvents.id,
      cycle: foundationViolationEvents.cycle,
      event: foundationViolationEvents.event,
      method: foundationViolationEvents.method,
      note: foundationViolationEvents.note,
      commitSha: foundationViolationEvents.commitSha,
      createdAt: foundationViolationEvents.createdAt,
    })
    .from(foundationViolationEvents)
    .where(
      and(
        eq(foundationViolationEvents.violationId, row.id),
        eq(foundationViolationEvents.projectId, row.projectId),
      ),
    )
    .orderBy(foundationViolationEvents.createdAt);

  if (rows.length === 0) return { state: "none" };
  return {
    state: "events",
    events: rows.map((r) => ({
      id: r.id,
      cycle: typeof r.cycle === "number" ? r.cycle : 1,
      event: toLifecycleEvent(r.event),
      method: r.method || null,
      note: r.note || null,
      commitSha: r.commitSha || null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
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
 *
 * Step 13 wraps the whole sequence in one transaction and appends a `superseded`
 * event per open row. Both halves matter: the transaction is what stops a rule
 * from being deleted while its breaches were left `open` and unattached, and
 * the event is what stops an alert from disappearing with no record of why.
 */
export async function deleteFoundationRuleAction(ruleId: string): Promise<FoundationResult> {
  const userId = await requireUserId();
  const rule = (await db.select().from(foundations).where(eq(foundations.id, ruleId)).limit(1))[0];
  if (!rule) return { ok: false, code: "not_found", error: "Rule not found." };
  const access = await getProjectWithAccess(userId, rule.projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  // The open rows are read before the write, inside the transaction, so the
  // `superseded` events can name the cycle each row belonged to. A supersede
  // that left no event would close an alert with nothing recording who closed it
  // or why, which is the same unauditable outcome a resolution without a reason
  // would be.
  await db.transaction(async (tx) => {
    const openRows = await tx
      .select({
        id: foundationViolations.id,
        projectId: foundationViolations.projectId,
        cycle: foundationViolations.cycle,
      })
      .from(foundationViolations)
      .where(
        and(eq(foundationViolations.foundationId, ruleId), eq(foundationViolations.status, "open")),
      );

    // Supersede while `foundation_id` still matches. The guard names the rule,
    // so this statement must precede the detach below or it would match nothing
    // and leave the breach `open` against a rule that no longer exists.
    await tx
      .update(foundationViolations)
      .set({ status: "superseded", foundationId: null })
      .where(
        and(eq(foundationViolations.foundationId, ruleId), eq(foundationViolations.status, "open")),
      );

    for (const row of openRows) {
      await tx.insert(foundationViolationEvents).values({
        violationId: row.id,
        projectId: row.projectId,
        cycle: row.cycle,
        event: "superseded",
        commitSha: null,
        method: null,
        evidence: null,
        // Says the rule was deleted rather than repeating the rule text, which
        // the caller supplied and which belongs in no analytics or audit string.
        note: "The Foundation rule was deleted, so its open breach was superseded.",
      });
    }

    // Detach the non-open rows (satisfied / already superseded) so the delete
    // below cannot trip the foreign key.
    await tx
      .update(foundationViolations)
      .set({ foundationId: null })
      .where(eq(foundationViolations.foundationId, ruleId));

    await tx.delete(foundations).where(eq(foundations.id, ruleId));
  });
  await trackEvent(APP_EVENTS.FOUNDATION_RULE_DELETED, {}, userId);
  revalidatePaths();
  return { ok: true };
}

/**
 * What a shadow resolution run is allowed to claim (docs/20 step 11).
 *
 * The distinction this type exists to enforce: a shadow pass that fails, is
 * disabled, or cannot reach the repository says nothing about whether the project
 * is compliant. Only `decided` carries decisions, and even then it reports what
 * *would* happen - `writesApplied` is a literal `0` and a resolved cycle in this
 * list is a decision that was logged, not a change that was made.
 */
export type FoundationResolutionShadowResult =
  | { state: "unauthorized" }
  | { state: "disabled"; note?: string }
  | { state: "no_repo" }
  | { state: "not_connected" }
  | { state: "no_key" }
  | { state: "unscanned" }
  | { state: "no_open_violations" }
  | { state: "failed"; message: string }
  | {
      state: "decided";
      mode: "shadow";
      records: ShadowResolutionRecord[];
      counts: FoundationResolutionPassResult["counts"];
      writesApplied: 0;
      /** Present when the configured mode is not the mode in force. */
      note?: string;
    };

/**
 * Run the Foundation resolution pass in shadow mode for one project.
 *
 * Read-only by construction: it resolves the pass, which writes nothing, and it
 * writes nothing itself - no revalidation, no event, no status change. The
 * returned records are the review artifact for the step 11 gate.
 *
 * Authorization is `getProjectWithAccess`, which joins on the workspace owner, so
 * this is owner-only (D8). A caller without access gets `unauthorized` and no
 * decision list, which is the required behaviour for docs/20 section 13 case 12:
 * an unauthorized caller must not receive an answer that reads as a clean state.
 *
 * The pass is verified against the newest snapshot's **commit sha**, not a branch
 * name. A branch tip moves between the run and the review, so a decision taken
 * against it could not be re-checked; a commit sha pins the tree the decision was
 * made about, which is the whole point of recording proof.
 */
export async function runFoundationResolutionShadowAction(
  projectId: string,
): Promise<FoundationResolutionShadowResult> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return { state: "unauthorized" };

  const mode = process.env.FOUNDATION_RESOLUTION_MODE;
  const setting = resolveResolutionMode(mode);
  if (setting.mode !== "shadow") {
    // This action is the *review* surface, so it reports decisions and never
    // applies them, whatever the mode says. `path` and `full` are enforced by
    // the scan path in lib/engine/foundation.ts during capture, not from here.
    // The refusal carries the reason, so an operator learns *why* a run reported
    // nothing instead of seeing an empty list that reads like "nothing to
    // resolve" (docs/20 section 13, case 14: an unconfigured verifier is not
    // evidence of compliance).
    const note =
      setting.mode === "path" || setting.mode === "full"
        ? `FOUNDATION_RESOLUTION_MODE is "${setting.mode}", so resolutions are applied automatically during capture. ` +
          "This action only reports shadow decisions; set the mode to \"shadow\" to review them without applying anything."
        : setting.note;
    return note ? { state: "disabled", note } : { state: "disabled" };
  }

  const [project] = await db
    .select({ workspaceId: projects.workspaceId, repoUrl: projects.repoUrl })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) return { state: "no_repo" };

  const repo = project.repoUrl ? GitHubRepoUrlSchema.safeParse(project.repoUrl) : null;
  if (!repo?.success) return { state: "no_repo" };

  const [credential] = await db
    .select({ accessToken: connectorCredentials.accessToken })
    .from(connectorCredentials)
    .where(
      and(
        eq(connectorCredentials.workspaceId, project.workspaceId),
        eq(connectorCredentials.provider, "github"),
      ),
    )
    .limit(1);
  if (!credential) return { state: "not_connected" };

  let accessToken: string;
  try {
    accessToken = await decryptSecret(credential.accessToken);
  } catch {
    return { state: "no_key" };
  }

  // The newest snapshot is the trigger context, not the state to verify. It is
  // recorded so a reviewer can see which scan prompted the pass, and its commit
  // is deliberately *not* used for verification: snapshots are also written from
  // Vercel production deployments, and a deployment can come from a branch the
  // project never intended to track. Verifying that commit is what produced the
  // confirmed false clean, where the snapshot predated the commit that created
  // the violation. The pass resolves the repository's own default branch itself.
  const [snapshot] = await db
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(and(eq(snapshots.projectId, projectId), eq(snapshots.source, "production")))
    .orderBy(desc(snapshots.capturedAt))
    .limit(1);
  if (!snapshot) return { state: "unscanned" };

  const pass = await runFoundationResolutionPass({
    projectId,
    repo: repo.data,
    accessToken,
    triggerSnapshotId: snapshot.id,
  });

  if (!pass.ran) {
    return pass.error
      ? { state: "failed", message: pass.error.message }
      : { state: "disabled", ...(pass.modeNote ? { note: pass.modeNote } : {}) };
  }
  if (pass.skippedBecause === "no_open_violations") return { state: "no_open_violations" };

  return {
    state: "decided",
    mode: "shadow",
    records: pass.records,
    counts: pass.counts,
    writesApplied: 0,
    ...(pass.modeNote ? { note: pass.modeNote } : {}),
  };
}

/**
 * The two ways a person closes a Foundation cycle, and nothing else.
 *
 * `resolved` is "the breach is dealt with". `dismissed` is "the detection was
 * wrong". They share a record, a status and an event shape and differ only in
 * `resolution_method`, because a dismissal that created its own status would
 * make "is this rule holding?" a question with two different answers depending
 * on which route closed the last cycle.
 */
export type FoundationViolationResolutionKind = "resolved" | "dismissed";

/**
 * Map the caller's intent onto the recorded method.
 *
 * Returns null for anything that is not one of the two decisions. A server
 * action's arguments arrive from the client, so the TypeScript union on
 * `FoundationViolationResolutionKind` is not a runtime guarantee: a stale
 * bundle, a hand-written request or a truncated value can deliver anything.
 * Falling back to `"human"` would record a method nobody chose, which is the
 * one thing the event log exists to prevent, so an unknown intent is refused
 * instead.
 */
function methodForKind(kind: FoundationViolationResolutionKind): HumanResolutionMethod | null {
  if (kind === "dismissed") return "human_dismissed";
  if (kind === "resolved") return "human";
  return null;
}

export type FoundationViolationResolutionResult =
  | { ok: true; method: HumanResolutionMethod }
  | {
      ok: false;
      code: "unauthorized" | "not_found" | "invalid" | "conflict";
      error: string;
    };

/**
 * Resolve one Foundation violation by human decision.
 *
 * The authorization order is the security-relevant part of this function and it
 * is deliberate. The violation id arrives from a client, so the project is taken
 * from the *row* and never from the caller: `getProjectWithAccess(userId,
 * row.projectId)` is asked about the project the violation actually belongs to,
 * and a caller who guessed another project's id receives `unauthorized` and no
 * data at all - never a "not found" that would confirm the row exists, and never
 * a success on someone else's breach.
 *
 * No repository state is verified here, and none is claimed. This action does not
 * read GitHub, does not consult the current-state pass, and leaves
 * `resolution_commit_sha` and `resolution_snapshot_id` empty, so a row closed
 * this way says a person decided rather than that the tree was inspected
 * (docs/20 section 5.4, step 13 decision 1).
 */
export async function resolveFoundationViolationAction(
  violationId: string,
  reason: string,
  kind: FoundationViolationResolutionKind,
): Promise<FoundationViolationResolutionResult> {
  const userId = await requireUserId();

  const method = methodForKind(kind);
  if (!method) {
    // Refused before the row is read: an intent that cannot be honored is not
    // going to become honorable with more of the request in hand.
    return { ok: false, code: "invalid", error: "That decision is not one of the two offered." };
  }

  const [row] = await db
    .select({
      id: foundationViolations.id,
      projectId: foundationViolations.projectId,
      cycle: foundationViolations.cycle,
    })
    .from(foundationViolations)
    .where(eq(foundationViolations.id, violationId))
    .limit(1);
  if (!row) return { ok: false, code: "not_found", error: "Violation not found." };

  const access = await getProjectWithAccess(userId, row.projectId);
  if (!access) return { ok: false, code: "unauthorized", error: "Project not found." };

  const outcome = await resolveViolationByHuman({
    projectId: row.projectId,
    violationId: row.id,
    cycle: row.cycle,
    userId,
    reason,
    method,
  });

  if (outcome.status === "invalid_reason") {
    return { ok: false, code: "invalid", error: outcome.detail };
  }
  if (outcome.status === "conflict") {
    // The cycle was closed between the read above and the write. The row is
    // already resolved or superseded, so this is not an error to retry blindly:
    // the decision somebody else already recorded stands.
    return {
      ok: false,
      code: "conflict",
      error: "This violation is no longer open, so it was not resolved again.",
    };
  }

  revalidatePaths();
  return { ok: true, method: outcome.method };
}

/**
 * Everything the Foundation-specific inspect dialog shows about one violation.
 *
 * Assembled from stored rows, plus a bounded commit-detail read for the diff of
 * the matched files. Nothing here is inferred: a field the scan could not
 * establish is absent rather than filled in, because this dialog is where a
 * reader goes to find out *why* Veben believes a rule is breached.
 */
export interface FoundationInspectView {
  id: string;
  rule: string;
  status: string;
  cycle: number;
  isRuleActive: boolean | null;
  /** The stored verdict and the method that produced it. */
  verdict: string | null;
  method: string | null;
  /** Which evaluator actually decided this - not the Blueprint. */
  evaluator: string | null;
  summary: string | null;
  matchedFiles: string[];
  /** Paths the evaluator actually examined, when it recorded the set. */
  examinedPaths: string[];
  detectedAt: string;
  firstCommitSha: string | null;
  latestCommitSha: string | null;
  /** Branches the repository-wide pass read, when detection was repo-wide. */
  branches: { name: string; commitSha: string; readable: boolean }[];
  /** False when the repository could not be fully read. */
  coverageComplete: boolean | null;
  unknownBecause: string | null;
  /** Commits the evaluator cited as the basis of the verdict. */
  evidenceCommits: { sha: string; message: string }[];
  /** The offending commit, from the project's own stored commit metadata. */
  commit: { sha: string; message: string; author: string; branch: string } | null;
  /** Bounded patch for the matched files only, when GitHub could be read. */
  diffs: { path: string; status: string; patch: string | null }[];
  /** Set when the diff could not be read, so its absence is stated not implied. */
  diffsUnavailable: string | null;
  /** How the cycle ended. Never a claim that the repository is now clean. */
  closure: { method: string; note: string | null; resolvedAt: string | null } | null;
  /**
   * The recorded resolution proof, projected exactly as the violations page
   * projects it (`toResolutionView`), so the two surfaces show the same proof.
   * Null unless the cycle carries a resolution method.
   */
  resolution: FoundationResolutionView | null;
}

/** Matched files shown, and the patch cap - both match the Foundation evidence. */
const INSPECT_DIFF_PATH_LIMIT = 20;
const INSPECT_PATCH_CAP = 1024;

function readObjectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The Foundation-specific inspect read.
 *
 * `projectId` and `violationId` are both client-supplied and both checked: the
 * violation must belong to a project the signed-in user owns, or this returns
 * null without revealing whether the row exists at all - the same rule
 * `resolveFoundationViolationAction` follows, so a guessed id cannot read another
 * project's breach.
 *
 * Strictly read-only. It creates no inspection row, appends no lifecycle event
 * and changes no status, which is what lets the Deviation inspect workflow keep
 * its own causal trace untouched.
 */
export async function getFoundationInspectAction(
  projectId: string,
  violationId: string,
): Promise<FoundationInspectView | null> {
  const userId = await requireUserId();
  const access = await getProjectWithAccess(userId, projectId);
  if (!access) return null;

  const row = (
    await db
      .select()
      .from(foundationViolations)
      .where(
        and(
          eq(foundationViolations.id, violationId),
          eq(foundationViolations.projectId, projectId),
        ),
      )
      .limit(1)
  )[0];
  if (!row) return null;

  const commitRow = row.commitSha
    ? (
        await db
          .select({
            sha: commits.sha,
            message: commits.message,
            author: commits.author,
            branch: commits.branch,
          })
          .from(commits)
          .where(and(eq(commits.sha, row.commitSha), eq(commits.projectId, projectId)))
          .limit(1)
      )[0]
    : null;

  const evidence = readObjectValue(row.evidence);
  const matched = Array.isArray(row.matchedFiles)
    ? row.matchedFiles.filter((f): f is string => typeof f === "string" && f.length > 0)
    : [];
  const branches = Array.isArray(evidence?.branches)
    ? (evidence!.branches as { name?: unknown; commitSha?: unknown; readable?: unknown }[])
        .filter((b) => b && typeof b.name === "string")
        .map((b) => ({
          name: b.name as string,
          commitSha: typeof b.commitSha === "string" ? b.commitSha : "",
          readable: b.readable !== false,
        }))
    : [];

  // The diff is the one thing not already stored. It is read for the matched
  // files only, and every failure mode degrades to an explanation rather than an
  // empty section that reads as "this commit changed nothing".
  let diffs: FoundationInspectView["diffs"] = [];
  let diffsUnavailable: string | null = null;
  const shaForDiff = row.commitSha || row.firstCommitSha || row.latestCommitSha;
  if (shaForDiff && matched.length > 0) {
    const repo = access.project.repoUrl
      ? GitHubRepoUrlSchema.safeParse(access.project.repoUrl)
      : null;
    if (!repo?.success) {
      diffsUnavailable = "This project has no repository URL, so the commit diff cannot be read.";
    } else {
      const [credential] = await db
        .select({ accessToken: connectorCredentials.accessToken })
        .from(connectorCredentials)
        .where(
          and(
            eq(connectorCredentials.workspaceId, access.workspaceId),
            eq(connectorCredentials.provider, "github"),
          ),
        )
        .limit(1);
      if (!credential) {
        diffsUnavailable =
          "GitHub is not connected for this workspace, so the commit diff cannot be read.";
      } else {
        try {
          const token = await decryptSecret(credential.accessToken);
          const files = await fetchGitHubCommitDetail(token, repo.data, shaForDiff);
          const wanted = new Set(matched);
          diffs = files
            .filter((f) => wanted.has(f.filename))
            .slice(0, INSPECT_DIFF_PATH_LIMIT)
            .map((f) => ({
              path: f.filename,
              status: f.status,
              patch: f.patch ? f.patch.slice(0, INSPECT_PATCH_CAP) : null,
            }));
          if (files.length === 0) {
            diffsUnavailable = "GitHub returned no file list for this commit.";
          }
        } catch {
          diffsUnavailable = "The commit diff could not be read from GitHub.";
        }
      }
    }
  }

  const method = toResolutionMethod(row.resolutionMethod);
  const closure =
    method === null && row.status === "satisfied"
      ? { method: "satisfied", note: null, resolvedAt: row.resolvedAt?.toISOString() ?? null }
      : method
        ? {
            method,
            note: row.resolutionNote || null,
            resolvedAt: row.resolvedAt?.toISOString() ?? null,
          }
        : null;

  // A superseded row has no rule row left to read, which is itself the fact the
  // dialog needs to explain the status rather than render a bare badge.
  const isRuleActive =
    row.foundationId === null
      ? null
      : ((await db
          .select({ isActive: foundations.isActive })
          .from(foundations)
          .where(eq(foundations.id, row.foundationId))
          .limit(1))[0]?.isActive ?? null);

  const citedCommits = Array.isArray(evidence?.commits)
    ? (evidence!.commits as { sha?: unknown; message?: unknown }[])
        .filter((c) => c && typeof c.sha === "string")
        .slice(0, 10)
        .map((c) => ({
          sha: c.sha as string,
          message: typeof c.message === "string" ? c.message : "",
        }))
    : [];

  return {
    id: row.id,
    rule: row.rule,
    status: row.status,
    cycle: typeof row.cycle === "number" ? row.cycle : 1,
    isRuleActive,
    verdict: row.verdict || null,
    method: row.method || null,
    evaluator: typeof evidence?.evaluator === "string" ? evidence.evaluator : null,
    summary: row.summary || null,
    matchedFiles: matched,
    examinedPaths: Array.isArray(evidence?.examinedPaths)
      ? evidence!.examinedPaths.filter((p): p is string => typeof p === "string")
      : [],
    detectedAt: row.detectedAt?.toISOString() ?? row.createdAt.toISOString(),
    firstCommitSha: row.firstCommitSha || null,
    latestCommitSha: row.latestCommitSha || null,
    branches,
    coverageComplete:
      typeof evidence?.coverageComplete === "boolean" ? evidence.coverageComplete : null,
    unknownBecause: typeof evidence?.unknownBecause === "string" ? evidence.unknownBecause : null,
    evidenceCommits: citedCommits,
    commit: commitRow ?? null,
    diffs,
    diffsUnavailable,
    closure,
    resolution: toResolutionView(row),
  };
}

function revalidatePaths() {
  revalidatePath("/blueprint");
  revalidatePath("/drift");
  revalidatePath("/drift/foundation-violations");
  revalidatePath("/as-built");
}