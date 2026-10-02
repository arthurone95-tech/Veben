/**
 * Group A.1 — the one-open-violation insert must name its conflict target.
 *
 * The engine's unit tests mock the database, so they can only observe the
 * config it hands to Drizzle. This file goes one level lower: it builds the
 * insert from the real table definition and the real `oneOpenViolationConflict`
 * target, checks the SQL that produces, and ties the target's predicate to the
 * index the migrations actually create. That is where a silent failure lives —
 * a partial unique index cannot be inferred as an arbiter, and a target-less
 * `onConflictDoNothing()` discards every conflict rather than just the one-open
 * one (docs/14 #67).
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import { PgDialect } from "drizzle-orm/pg-core";
import { foundationViolations } from "@/lib/db/schema";
import { oneOpenViolationConflict } from "@/lib/db/foundation-violations";

const dialect = new PgDialect();
const db = drizzle(async () => ({ rows: [] }), {}, () => dialect);

const INDEX_NAME = "foundation_violations_one_open_idx";

/**
 * The `CREATE UNIQUE INDEX` statements in drizzle/ that define the arbiter.
 *
 * `IF NOT EXISTS` re-issues are excluded on purpose: 0003 creates the index and
 * 0009 re-states it guarded, because the index was created in SQL but never
 * declared in the schema (docs/14 #72, D13). `tests/unit/foundation-schema-migration.test.ts`
 * asserts that those two statements agree.
 */
function declaredIndexDdl(): string[] {
  const dir = join(process.cwd(), "drizzle");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .flatMap((f) => readFileSync(join(dir, f), "utf8").split(/;-->\s*statement-breakpoint|;/))
    .map((statement) => statement.trim())
    .filter(
      (statement) =>
        statement.includes(INDEX_NAME) &&
        /CREATE\s+UNIQUE\s+INDEX/i.test(statement) &&
        !/IF\s+NOT\s+EXISTS/i.test(statement),
    );
}

function insertSql() {
  return db
    .insert(foundationViolations)
    .values({
      projectId: "00000000-0000-0000-0000-000000000001",
      foundationId: "00000000-0000-0000-0000-000000000002",
      commitSha: "abc1234",
      rule: "never commit api keys",
      status: "open",
      verdict: "violated",
      method: "deterministic",
    })
    .onConflictDoNothing(oneOpenViolationConflict)
    .toSQL().sql;
}

describe("foundation_violations one-open invariant", () => {
  it("renders the engine's conflict target as an explicit partial-index arbiter", () => {
    const query = insertSql();
    expect(query).toContain(`on conflict ("foundation_id")`);
    expect(query).toContain("where status = 'open'");
    expect(query).toContain("do nothing");
  });

  it("is created by exactly one migration, as a partial unique index", () => {
    const ddl = declaredIndexDdl();
    expect(ddl).toHaveLength(1);
    expect(ddl[0]).toMatch(/\("foundation_id"\)/);
    expect(ddl[0]).toMatch(/where\s+status\s*=\s*'open'/i);
  });
  it("targets the same predicate the database index is created with", () => {
    // If the migration's predicate ever changes, this fails instead of the
    // insert silently matching no index and the invariant being enforced by
    // nothing.
    const ddlPredicate = declaredIndexDdl()[0].match(/where\s+(status\s*=\s*'open')/i)?.[1];
    const insertPredicate = insertSql().match(/on conflict \("foundation_id"\) where (.+?) do nothing/)?.[1];

    expect(ddlPredicate).toBeDefined();
    expect(insertPredicate?.replace(/\s+/g, " ")).toBe(ddlPredicate?.replace(/\s+/g, " "));
  });

  it("would not match the index without the predicate", () => {
    // Guards the specific regression: dropping `where` from the conflict target
    // leaves an arbiter Postgres cannot resolve against a partial index.
    const withoutPredicate = db
      .insert(foundationViolations)
      .values({
        projectId: "00000000-0000-0000-0000-000000000001",
        foundationId: "00000000-0000-0000-0000-000000000002",
        commitSha: "abc1234",
        rule: "r",
      })
      .onConflictDoNothing({ target: foundationViolations.foundationId })
      .toSQL().sql;

    expect(withoutPredicate).toContain('on conflict ("foundation_id")');
    expect(withoutPredicate).not.toContain("where status = 'open'");
  });
});
