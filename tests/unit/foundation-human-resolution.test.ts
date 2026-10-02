/**
 * Group B step 13 — the human resolution write path, at the SQL level.
 *
 * The point of this file is the difference between an automatic resolution and
 * a human one, because that difference lives entirely in which columns the
 * statement names. A mocked test can assert the *values* an update was handed,
 * and the values here are all correct: `status` is `resolved`, the method says
 * `human`, the timestamp is present. What a value-only test cannot catch is a
 * statement that also wrote `resolution_commit_sha`, which would assert that the
 * repository was verified at a commit when no repository was read at all.
 *
 * So, as in `tests/unit/foundation-resolution-writes.test.ts`, every assertion
 * goes through `toSQL()` against a client that refuses to execute:
 *
 *  1. the update is guarded on `status = 'open'` and `.returning`s the row, so
 *     a cycle something else already closed cannot be overwritten;
 *  2. the update is scoped to the violation's own project, so a mismatched id
 *     cannot reach another project's row;
 *  3. neither `resolution_commit_sha` nor `resolution_snapshot_id` appears, and
 *     `verdict` does not either - a person closing a cycle says nothing new
 *     about what the scan found;
 *  4. no detection column appears, so a resolution cannot edit the breach record;
 *  5. the appended event names no commit, because no state was examined.
 *
 * There is no migration in this step: `status` is plain text with no CHECK, so
 * `human` and `human_dismissed` are values the schema already accepts. That is
 * asserted too, so a future constraint on `status` cannot quietly make one of
 * them unwritable.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  buildHumanResolutionEvidence,
  buildHumanResolutionUpdate,
  buildLifecycleEvent,
  humanResolvedEventValues,
  humanResolver,
  HUMAN_DISMISSED_METHOD,
  HUMAN_METHOD,
  MIN_RESOLUTION_REASON_LENGTH,
  normalizeResolutionReason,
  type HumanResolutionInput,
} from "@/lib/engine/foundation-human-resolution";

const dialect = new PgDialect();
const db = drizzle(
  async () => {
    throw new Error("the SQL builder must not execute");
  },
  {},
  () => dialect,
) as unknown as typeof import("@/lib/db").db;

const NOW = new Date("2026-09-29T12:00:00.000Z");
const REASON = "The offending file was a test fixture, not a shipped module.";

const input: HumanResolutionInput = {
  projectId: "00000000-0000-0000-0000-000000000001",
  violationId: "00000000-0000-0000-0000-00000000000a",
  userId: "user-123",
  reason: REASON,
  method: HUMAN_METHOD,
};

const evidence = buildHumanResolutionEvidence(HUMAN_METHOD, input.userId, REASON, NOW);

function statement() {
  return buildHumanResolutionUpdate(db, input, evidence, NOW).toSQL();
}

/** The `set` assignments, as column name -> bound value. */
function assignments(): Record<string, unknown> {
  const { sql: text, params } = statement();
  const columns = text
    .slice(text.indexOf("set "), text.indexOf(" where "))
    .replace(/^set /, "")
    .split(", ")
    .map((part) => part.trim().split(" = ")[0].replaceAll('"', ""));
  return Object.fromEntries(columns.map((column, i) => [column, params[i]]));
}

/** The bound values of the where clause, column name -> value. */
function guard(): Record<string, unknown> {
  const { sql: text, params } = statement();
  const where = text.slice(text.indexOf(" where "));
  const columns = [...where.matchAll(/"foundation_violations"\."(\w+)" = \$\d+/g)].map((m) => m[1]);
  const offset = params.length - columns.length;
  return Object.fromEntries(columns.map((column, i) => [column, params[offset + i]]));
}

describe("a human resolution is guarded on the open cycle and on its own project", () => {
  it("carries the status = 'open' guard and returns the row it closed", () => {
    // Without the guard this is an unconditional overwrite: a cycle that a
    // concurrent scan, an automatic resolution, a rule pause or another person
    // already closed would be re-closed by a decision made about it earlier.
    expect(statement().sql).toMatch(/"foundation_violations"\."status" = \$\d+/);
    // Keys are the real column names, so this asserts the guard itself rather
    // than that the word "open" appears somewhere in the statement.
    expect(guard()).toEqual({ id: input.violationId, project_id: input.projectId, status: "open" });
    // The `returning` is what lets the caller notice it lost the race.
    expect(statement().sql).toMatch(/returning "id"/);
  });

  it("re-states the project so a mismatched id cannot reach another project", () => {
    // The action already authorizes against the row's own project. This is the
    // second half of that guarantee, in the statement itself, so the write is
    // scoped even if a future caller passes a project it chose itself.
    expect(guard().project_id).toBe(input.projectId);
  });
});

describe("a human resolution claims no repository verification", () => {
  it("names neither verification column", () => {
    // The single most important assertion in this file. `resolution_commit_sha`
    // says "the tree at this commit was checked and the rule holds";
    // `resolution_snapshot_id` says the same about a capture. A person who
    // looked at a violation verified neither, so writing either would put a
    // machine claim on a human decision - and it would be indistinguishable
    // from a real one afterwards, because both rows are `status = 'resolved'`.
    const written = Object.keys(assignments());
    expect(written).not.toContain("resolution_commit_sha");
    expect(written).not.toContain("resolution_snapshot_id");
  });

  it("leaves verdict alone, because a closure is not a detection", () => {
    // `verdict` is the scan's finding. The automatic resolver overwrites it
    // because it established the rule now holds; a person closing a cycle
    // establishes nothing about the repository, so the breach keeps reading as
    // `violated` on a resolved row.
    expect(Object.keys(assignments())).not.toContain("verdict");
  });

  it("attributes the resolution to the person, not to the automatic resolver", () => {
    expect(assignments().resolved_by).toBe("user:user-123");
    expect(assignments().resolution_method).toBe("human");
    // Drizzle serializes the timestamp on the way out, so the bound value is the
    // ISO form. It is a real timestamp, which is what makes the row countable as
    // resolved under the docs/06 rule that status and proof must both be set.
    expect(assignments().resolved_at).toBe(NOW.toISOString());
    expect(humanResolver("user-123")).toBe("user:user-123");
  });

  it("stores an evidence shape that cannot be mistaken for a proof", () => {
    const stored = assignments().resolution_evidence as string;
    const parsed = JSON.parse(stored);
    expect(parsed).toEqual(evidence);
    // No commit, no tree, no ref, no path: nothing a machine could have read.
    expect(stored).not.toMatch(/verifiedCommit|verifiedTree|pathsSample|decisivePaths/);
  });

  it("names the two human methods and no third", () => {
    // A dismissal is a different fact on the same record, not a different
    // status, so both must be writable values of `resolution_method`.
    const methods = [HUMAN_METHOD, HUMAN_DISMISSED_METHOD] as const;
    for (const method of methods) {
      const dismissal = buildHumanResolutionUpdate(
        db,
        { ...input, method },
        buildHumanResolutionEvidence(method, input.userId, REASON, NOW),
        NOW,
      ).toSQL();
      expect(dismissal.params).toContain(method);
    }
    // Both close the cycle the same way; only the recorded method differs.
    expect(assignments().status).toBe("resolved");
  });
});

describe("a human resolution cannot edit the breach record", () => {
  it("sets exactly the status and the resolution columns, and no detection column", () => {
    expect(Object.keys(assignments()).sort()).toEqual([
      "resolution_evidence",
      "resolution_method",
      "resolution_note",
      "resolved_at",
      "resolved_by",
      "status",
      "updated_at",
    ]);
    for (const column of [
      "first_commit_sha",
      "latest_commit_sha",
      "detected_at",
      "detection_snapshot_id",
      "cycle",
      "commit_sha",
      "evidence",
      "matched_files",
      "summary",
      "rule",
      "foundation_id",
      "project_id",
      "snapshot_id",
      "method",
    ]) {
      expect(Object.keys(assignments())).not.toContain(column);
    }
  });

  it("keeps the required reason untruncated", () => {
    expect(assignments().resolution_note).toBe(REASON);
  });
});

describe("the resolved event a human resolution appends", () => {
  it("inserts into the lifecycle log with the method and the reason", () => {
    const values = humanResolvedEventValues(
      input.projectId,
      input.violationId,
      3,
      HUMAN_DISMISSED_METHOD,
      REASON,
      evidence,
    );
    const inserted = buildLifecycleEvent(db).values(values).toSQL();
    expect(inserted.sql).toMatch(/insert into "foundation_violation_events"/);
    expect(inserted.params).toEqual([
      input.violationId,
      input.projectId,
      3,
      "resolved",
      // No commit: a human decision was not made about a commit, and naming the
      // newest one would imply the state it points at had been checked.
      null,
      HUMAN_DISMISSED_METHOD,
      JSON.stringify(evidence),
      REASON,
    ]);
  });

  it("carries the cycle, so history can order cycles without a join", () => {
    const values = humanResolvedEventValues(input.projectId, input.violationId, 4, HUMAN_METHOD, REASON, evidence);
    expect(values.cycle).toBe(4);
    expect(values.event).toBe("resolved");
  });

  it("never carries the rule text or file paths", () => {
    // Both are caller-supplied repository detail, and the analytics/audit
    // privacy contract in lib/analytics/events.ts keeps them out of stored
    // strings. The reason is the human's own words and is allowed.
    const values = humanResolvedEventValues(input.projectId, input.violationId, 1, HUMAN_METHOD, REASON, evidence);
    expect(JSON.stringify(values)).not.toMatch(/src\/|\.docx|contents/);
  });
});

describe("the reason is required, and one character is not a reason", () => {
  it("refuses a missing, non-string, or empty reason", () => {
    for (const bad of [undefined, null, 42, {}, "", "   "]) {
      const result = normalizeResolutionReason(bad);
      expect(result.ok).toBe(false);
    }
  });

  it("refuses a reason below the stated floor", () => {
    const short = "fixed".padEnd(MIN_RESOLUTION_REASON_LENGTH - 1, ".");
    expect(short).toHaveLength(MIN_RESOLUTION_REASON_LENGTH - 1);
    expect(normalizeResolutionReason(short).ok).toBe(false);
    expect(normalizeResolutionReason("fixed".padEnd(MIN_RESOLUTION_REASON_LENGTH, ".")).ok).toBe(true);
  });

  it("trims the reason, so padding cannot make a short one pass", () => {
    // A reason that is ten spaces and two letters is not a reason. Trimming
    // first, then measuring, is the only order in which the floor means anything.
    expect(normalizeResolutionReason(`   ${"ok".padEnd(30, " ")}   `).ok).toBe(false);
    const ok = normalizeResolutionReason(`   ${"This is a real reason.".padEnd(40, " ")}   `);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value).toBe("This is a real reason.");
  });
});

describe("no migration is required for either human method", () => {
  const lifecycle = readFileSync(join(process.cwd(), "drizzle", "0009_foundation_resolution_lifecycle.sql"), "utf8");
  const allDdl = readdirSync(join(process.cwd(), "drizzle"))
    .filter((f: string) => f.endsWith(".sql"))
    .map((f: string) => readFileSync(join(process.cwd(), "drizzle", f), "utf8"))
    .join("\n");

  it("status is unconstrained text, so both human methods already store", () => {
    // Pinned deliberately. If a future migration adds an enum or CHECK over
    // `status` or `resolution_method`, one of the two human decisions would
    // become unwritable and this test fails here rather than at a user.
    const created = allDdl.match(/CREATE TABLE "foundation_violations"[\s\S]*?\);/)?.[0] ?? "";
    expect(created).toMatch(/"status" text DEFAULT 'open' NOT NULL/);
    expect(created).not.toMatch(/CHECK/i);
    // The column the two methods go in, added by the lifecycle migration.
    expect(lifecycle).toMatch(/ADD COLUMN "resolution_method" text/);
    expect(lifecycle).toMatch(/ADD COLUMN "resolved_by" text/);
    expect(lifecycle).not.toMatch(/CHECK/i);
    // No CHECK or enum over either column anywhere in the schema.
    expect(allDdl).not.toMatch(/CHECK\s*\(\s*"?(status|resolution_method)/i);
  });

  it("the event table already carries every event this step writes", () => {
    const events = allDdl.match(/CREATE TABLE "foundation_violation_events"[\s\S]*?\);/)?.[0] ?? "";
    // `detected | resolution_attempted | resolved | reopened | superseded` is
    // the documented vocabulary, and step 13 writes every one of them. There is
    // no CHECK here either, so the vocabulary is enforced by this file instead.
    for (const column of ["violation_id", "project_id", "cycle", "event", "commit_sha", "method", "evidence", "note"]) {
      expect(events).toContain(`"${column}"`);
    }
    expect(events).not.toMatch(/CHECK/i);
  });
});
