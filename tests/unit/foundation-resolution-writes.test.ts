/**
 * Group B step 12 — the resolution write path, at the SQL level.
 *
 * `tests/unit/foundation-resolution.test.ts` observes the write through a mocked
 * database, so it can assert which *columns* were set but not the statement the
 * database receives. This file goes one level lower, the same way
 * `tests/unit/foundation-conflict-target.test.ts` does for the insert's conflict
 * target, and it checks the four things that only exist in the SQL:
 *
 *  1. the update carries the `status = 'open'` guard, which is what makes a
 *     resolution safe to run against rows read at the start of the pass;
 *  2. the update names no detection column, so a resolution cannot edit the
 *     record of the breach that motivated it;
 *  3. the event is an insert into `foundation_violation_events`, and the
 *     migrations put no trigger on that table that could refuse it;
 *  4. a `resolved` row is outside the one-open partial index, so the next
 *     breach of the same rule can open a new cycle beside it (scenario F).
 *
 * The last one is the reopen guarantee, and it is a property of the index
 * predicate rather than of any code path, so nothing else in the suite can
 * catch a change to it.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";
import {
  buildResolutionUpdate,
  buildResolvedEvent,
  isAutoResolvableFamily,
  resolvedEventValues,
  type ResolutionProof,
  type ShadowResolutionRecord,
} from "@/lib/engine/foundation-resolution";
import { foundationViolations } from "@/lib/db/schema";

const dialect = new PgDialect();
/**
 * A client that refuses to execute.
 *
 * Every assertion in this file goes through `toSQL()`, so reaching the
 * callback would mean a test had started hitting a database instead of
 * inspecting a statement.
 *
 * The cast is because the builders are typed against the project's
 * `PostgresJsDatabase` and the proxy driver is a different driver with a
 * structurally incompatible `then`. Nothing here depends on the driver: the
 * statements are rendered from the same schema objects, which is the part
 * under test.
 */
const db = drizzle(
  async () => {
    throw new Error("the SQL builder must not execute");
  },
  {},
  () => dialect,
) as unknown as typeof import("@/lib/db").db;

const NOW = new Date("2026-09-29T12:00:00.000Z");

const record = {
  violationId: "00000000-0000-0000-0000-00000000000a",
  foundationId: "00000000-0000-0000-0000-00000000000b",
  cycle: 1,
  rule: "No python files.",
  family: "technology_denylist",
  decision: "would_resolve",
  reason: "No file in the repository is a python file.",
  evaluations: [],
  offendingPaths: [],
  examinedCandidates: 0,
  candidateCommitSha: "newest0000",
  firstCommitSha: "breach0000",
  detectedAt: "2026-09-01T09:00:00.000Z",
  ancestry: "descendant",
  verifiedRef: "main",
  verifiedCommit: "0f1e2d3c4b5a69788796a5b4c3d2e1f009182736",
  verifiedTree: "treesha1",
  // One branch read, and it was readable. The repository-wide claim rests on
  // every branch being readable, so these are the load-bearing fields of the
  // fixture rather than incidental detail.
  branches: [
    {
      name: "main",
      commitSha: "0f1e2d3c4b5a69788796a5b4c3d2e1f009182736",
      treeSha: "treesha1",
      isDefault: true,
      readable: true,
    },
  ],
  triggerSnapshotId: "00000000-0000-0000-0000-00000000000c",
  requestsUsed: 3,
  contentReadsUsed: 0,
} satisfies ShadowResolutionRecord;

const proof = {
  mode: "path",
  ref: "main",
  verifiedCommit: record.verifiedCommit,
  verifiedTree: "treesha1",
  branches: record.branches,
  ancestry: "descendant",
  detectionCommitSha: "breach0000",
  family: "technology_denylist",
  ancestryMergeBase: "mergebase1",
  pathsExamined: 42,
  pathsSample: [],
  contentReads: 0,
  intents: [
    { family: "technology_denylist", verdict: "satisfied", examinedCandidates: 0, decisivePaths: [] },
  ],
  candidateCommitSha: "newest0000",
  note: record.reason,
  decidedAt: NOW.toISOString(),
} satisfies ResolutionProof;

function updateSql(): string {
  return buildResolutionUpdate(db, record, proof, null, NOW).toSQL().sql;
}

/**
 * The values a statement binds, in order.
 *
 * Drizzle parameterizes every value, so the interesting content of these
 * statements is in the params rather than in the SQL text. Asserting on params
 * is what makes "the guard is `open`" and not "`open` appears somewhere" - a
 * bound value cannot be confused with a column name in the statement.
 */
function updateParams(): unknown[] {
  return buildResolutionUpdate(db, record, proof, null, NOW).toSQL().params;
}

/** The `set` assignments, as column name -> bound value. */
function assignments(): Record<string, unknown> {
  const columns = updateSql()
    .slice(updateSql().indexOf("set "), updateSql().indexOf(" where "))
    .replace(/^set /, "")
    .split(", ")
    .map((part) => part.trim().split(" = ")[0].replaceAll('"', ""));
  const params = updateParams();
  return Object.fromEntries(columns.map((column, i) => [column, params[i]]));
}

function eventParams(): unknown[] {
  return buildResolvedEvent(db).values(resolvedEventValues("p1", record, proof)).toSQL().params;
}

/** The bound values of the guarded where clause, column name -> value. */
function updateGuard(): Record<string, unknown> {
  const where = updateSql().slice(updateSql().indexOf(" where "));
  const columns = [...where.matchAll(/"foundation_violations"\."(\w+)" = \$\d+/g)].map(
    (m) => m[1],
  );
  const params = updateParams();
  const offset = params.length - columns.length;
  return Object.fromEntries(columns.map((column, i) => [column, params[offset + i]]));
}

function migrationDdl(): string {
  const dir = join(process.cwd(), "drizzle");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
}

describe("the resolution update is guarded and touches nothing but the resolution", () => {
  it("carries the status = 'open' guard", () => {
    // Without this predicate the write is an unconditional overwrite: a cycle
    // that a concurrent scan, an operator or a rule pause already closed would
    // be reopened by a decision made about it before that happened. The
    // `returning` is what lets the caller notice, and a mocked test can see
    // neither the guard nor the `returning` in the statement.
    expect(updateSql()).toMatch(/"foundation_violations"\."status" = \$\d+/);
    expect(updateGuard()).toEqual({ id: record.violationId, status: "open" });
    expect(updateSql()).toMatch(/returning "id"/);
  });

  it("sets exactly the status and resolution columns", () => {
    expect(Object.keys(assignments()).sort()).toEqual([
      "resolution_commit_sha",
      "resolution_evidence",
      "resolution_method",
      "resolution_note",
      "resolution_snapshot_id",
      "resolved_at",
      "resolved_by",
      "status",
      "updated_at",
      "verdict",
    ]);
  });

  it("names no detection column, so a resolution cannot edit the breach record", () => {
    // docs/20 section 11.2. Each of these would be invisible to a test that
    // checked the *values*, because the value would be correct - the column
    // simply has no business being in the statement.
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
    ]) {
      expect(Object.keys(assignments())).not.toContain(column);
    }
  });

  it("records the status as resolved, not as the unproven satisfied", () => {
    // `satisfied` is the name the detection path uses for a closure that carried
    // no proof, and docs/20 section 8.4 retires it as a terminal state precisely
    // because it reads like a resolution. The two must stay distinguishable, so
    // this asserts `resolved` literally rather than just "not open".
    expect(assignments().status).toBe("resolved");
  });

  it("attributes the resolution to the automatic current-state resolver", () => {
    // Not a user id, and not a method that could be read as a person having
    // looked at it. An auditor has to be able to tell the two apart.
    expect(assignments().resolved_by).toBe("current_state");
    expect(assignments().resolution_method).toBe("current_state");
    expect(assignments().resolution_commit_sha).toBe(record.verifiedCommit);
  });

  it("stores the proof as JSON that carries no file content", () => {
    const proofJson = assignments().resolution_evidence as string;
    expect(JSON.parse(proofJson)).toEqual(proof);
    expect(proofJson).not.toMatch(/contents|base64/);
  });
});

describe("the resolved event is an append to the lifecycle log", () => {
  it("inserts into foundation_violation_events with the cycle and the commit", () => {
    const sql = buildResolvedEvent(db)
      .values(resolvedEventValues("p1", record, proof))
      .toSQL().sql;
    expect(sql).toMatch(/insert into "foundation_violation_events"/);
    expect(eventParams()).toEqual([
      record.violationId,
      "p1",
      record.cycle,
      "resolved",
      record.verifiedCommit,
      "current_state",
      JSON.stringify(proof),
      "The rule's forbidden condition is absent from the verified current state.",
    ]);
  });

  it("carries the same proof the row does", () => {
    const values = resolvedEventValues("p1", record, proof);
    expect(values.evidence).toEqual(proof);
    expect(values.violationId).toBe(record.violationId);
    expect(values.projectId).toBe("p1");
    // The cycle travels on the event so a history read can order cycles without
    // joining back to a row a later breach may now own.
    expect(values.cycle).toBe(record.cycle);
  });

  it("is not blocked by a trigger, because append-only is a writer contract", () => {
    // Migration 0010 states this as an explicit decision: a rule that blocked
    // deletes would also block the rule-deletion cleanup that detaches a deleted
    // rule's rows. This pins it, so adding a trigger later is a deliberate act
    // that fails here rather than a surprise that breaks every resolution.
    const ddl = migrationDdl();
    expect(ddl).toMatch(/CREATE TABLE "foundation_violation_events"/);
    expect(ddl).not.toMatch(/CREATE\s+TRIGGER[\s\S]*foundation_violation_events/i);
    expect(ddl).toMatch(/foundation_violation_events[\s\S]*ENABLE ROW LEVEL SECURITY/);
  });
});

describe("a resolved cycle is outside the one-open invariant, so a breach can reopen", () => {
  it("is created with a predicate on status = 'open' only", () => {
    // Scenario F. If the index covered every status, a resolved cycle would hold
    // the rule's unique slot forever and the next breach could not be recorded at
    // all - the reopen would fail as "already_open" and the violation would
    // disappear with no trace.
    const index = migrationDdl().match(
      /CREATE UNIQUE INDEX[^;]*foundation_violations_one_open_idx[^;]*;/i,
    )?.[0];
    expect(index).toBeDefined();
    expect(index).toMatch(/where\s+status\s*=\s*'open'/i);
  });

  it("is declared on the same predicate in the schema", () => {
    // The declared index and the migration must agree, or a future
    // `db:generate` would emit a second, different index. Same reasoning as
    // `tests/unit/foundation-conflict-target.test.ts`.
    const declared = getTableConfig(foundationViolations).indexes.find(
      (i) => i.config.name === "foundation_violations_one_open_idx",
    );
    expect(declared).toBeDefined();
    expect(declared?.config.unique).toBe(true);
    // `where` is a Drizzle SQL object rather than a string, so it has to be
    // rendered through the dialect to be compared with the migration's DDL.
    const rendered = dialect.sqlToQuery(
      declared?.config.where as unknown as ReturnType<typeof import("drizzle-orm").sql>,
    );
    expect(rendered.sql).toMatch(/status = 'open'/);
    expect(rendered.params).toEqual([]);
  });

  it("leaves the previous cycle's row readable rather than reusing it", () => {
    // The reopen is a new row with the next cycle number, written by
    // `persistResult`. What the resolution must guarantee is only that it did
    // not take the row out of the way: it did not delete it, and it did not
    // change its cycle.
    expect(Object.keys(assignments())).not.toContain("cycle");
    expect(updateSql()).not.toMatch(/delete/i);
  });
});

describe("the auto-resolvable allowlist is closed", () => {
  it("names only families decided from repository state", () => {
    for (const family of [
      "extension_denylist",
      "binary_denylist",
      "technology_denylist",
      "technology_allowlist",
      "secret_denylist",
    ] as const) {
      expect(isAutoResolvableFamily(family)).toBe(true);
    }
  });

  it("excludes the families that need a person, by construction", () => {
    // Not a snapshot of today's families: a family absent from the list is
    // refused whether or not the predicate registry knows it, so adding a new
    // family cannot hand it the authority to close a violation.
    expect(isAutoResolvableFamily("message_rule")).toBe(false);
    expect(isAutoResolvableFamily("ai_semantic")).toBe(false);
    expect(isAutoResolvableFamily("something_new" as never)).toBe(false);
  });
});
