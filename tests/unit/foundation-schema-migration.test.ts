/**
 * Step 8 (docs/20 section 8 and 11.3) — the resolution lifecycle schema and the
 * migration chain that creates it.
 *
 * The schema itself is type-checked, and `pnpm db:generate` reports no drift,
 * but neither of those proves the *migration chain* is safe. This file checks
 * the chain, because that is where the irreversible parts live:
 *
 *   - `foundation_violations_project_created_idx` was created by 0003 but was in
 *     no snapshot, so every generate would try to create a duplicate. D13
 *     adopted it into schema.ts; these tests fail if that adoption is undone.
 *   - Legacy rows must not be relabelled `resolved`. docs/20 sections 8.4 and
 *     11.3 proposed exactly that, and decision D1 overrode it: a legacy
 *     `satisfied` row carries no proof and must keep saying so.
 *   - The backfills are what stop `detected_at` from claiming every existing
 *     breach was detected at the moment the migration ran.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { foundationViolationEvents, foundationViolations } from "@/lib/db/schema";

const DRIZZLE_DIR = join(process.cwd(), "drizzle");
const SNAPSHOT_DIR = join(DRIZZLE_DIR, "meta");

function readMigration(name: string): string {
  return readFileSync(join(DRIZZLE_DIR, name), "utf8");
}

/** Every migration file, oldest first. */
function migrationFiles(): string[] {
  return readdirSync(DRIZZLE_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function migrationText(): { file: string; sql: string }[] {
  return migrationFiles().map((file) => ({ file, sql: readMigration(file) }));
}

interface SnapshotColumn {
  type: string;
  default?: string;
  notNull: boolean;
}

interface SnapshotIndex {
  name: string;
  isUnique?: boolean;
  columns: { expression: string }[];
  where?: string;
}

interface SnapshotTable {
  columns: Record<string, SnapshotColumn>;
  indexes: Record<string, SnapshotIndex>;
}

interface Snapshot {
  id: string;
  prevId: string;
  tables: Record<string, SnapshotTable>;
}

function newestSnapshot(): Snapshot {
  const files = readdirSync(SNAPSHOT_DIR)
    .filter((f) => /^00\d\d_snapshot\.json$/.test(f))
    .sort();
  return JSON.parse(readFileSync(join(SNAPSHOT_DIR, files[files.length - 1]), "utf8")) as Snapshot;
}

function tableSchema(name: string): SnapshotTable {
  return newestSnapshot().tables[`public.${name}`];
}

/** The database column names of a table object, as the snapshot records them. */
function schemaColumnNames(table: Parameters<typeof getTableColumns>[0]): string[] {
  return Object.values(getTableColumns(table))
    .map((column) => column.name)
    .sort();
}

describe("drizzle snapshots stay in step with the schema (no duplicate-index drift)", () => {
  it("records the adopted foundation_violations_project_created_idx", () => {
    // 0003 created it in SQL only. If it is missing here, the next
    // `db:generate` diffs schema.ts against a snapshot that has never heard of
    // it and emits a second CREATE for a name that already exists.
    expect(Object.keys(tableSchema("foundation_violations").indexes)).toContain(
      "foundation_violations_project_created_idx",
    );
  });

  it("keeps the adopted index on the columns the project-scoped reads order by", () => {
    const index = tableSchema("foundation_violations").indexes.foundation_violations_project_created_idx;
    // lib/actions/foundation.ts, history.ts and sync.ts all filter project_id
    // and order by created_at, so this pair is the query this index serves.
    expect(index.columns.map((c) => c.expression)).toEqual(["project_id", "created_at"]);
  });

  it("creates that index exactly once, and only idempotently afterwards", () => {
    const creations = migrationText()
      .flatMap(({ file, sql }) =>
        sql
          .split(/;-->\s*statement-breakpoint|;/)
          .map((statement) => ({ file, statement: statement.trim() }))
          .filter(({ statement }) =>
            /CREATE\s+(UNIQUE\s+)?INDEX/i.test(statement) &&
            statement.includes("foundation_violations_project_created_idx"),
          ),
      )
      .map(({ file, statement }) => ({ file, statement: statement.replace(/\s+/g, " ") }));

    // 0003 is the original; 0009 may only re-issue it guarded, so applying the
    // chain to a database that already ran 0003 cannot fail on a duplicate name.
    const original = creations.filter(({ statement }) => !/IF\s+NOT\s+EXISTS/i.test(statement));
    const guarded = creations.filter(({ statement }) => /IF\s+NOT\s+EXISTS/i.test(statement));

    expect(original).toHaveLength(1);
    expect(original[0].file).toBe("0003_mighty_mesmero.sql");
    expect(guarded.every(({ file }) => file === "0009_foundation_resolution_lifecycle.sql")).toBe(true);
  });

  it("gives the adopted index the same definition as 0003 created", () => {
    const ddl = migrationText()
      .find(({ file }) => file === "0003_mighty_mesmero.sql")!
      .sql.split(/;-->\s*statement-breakpoint|;/)
      .find((s) => s.includes("foundation_violations_project_created_idx"))!;
    expect(ddl.replace(/\s+/g, " ")).toContain('("project_id","created_at")');
  });

  it("leaves the one-open-per-rule invariant untouched", () => {
    const oneOpen = tableSchema("foundation_violations").indexes.foundation_violations_one_open_idx;
    expect(oneOpen.isUnique).toBe(true);
    expect(oneOpen.columns.map((c) => c.expression)).toEqual(["foundation_id"]);
    expect(oneOpen.where).toBe("status = 'open'");
  });
});

describe("resolution lifecycle columns (0009)", () => {
  const LIFECYCLE_COLUMNS = [
    "detected_at",
    "first_commit_sha",
    "latest_commit_sha",
    "detection_snapshot_id",
    "cycle",
    "resolved_at",
    "resolved_by",
    "resolution_commit_sha",
    "resolution_snapshot_id",
    "resolution_method",
    "resolution_evidence",
    "resolution_note",
  ];

  it("declares them in the schema and records them in the snapshot", () => {
    for (const column of LIFECYCLE_COLUMNS) {
      expect(schemaColumnNames(foundationViolations)).toContain(column);
      expect(Object.keys(tableSchema("foundation_violations").columns)).toContain(column);
    }
  });

  it("adds every one of them in the migration", () => {
    const sql = readMigration("0009_foundation_resolution_lifecycle.sql");
    for (const column of LIFECYCLE_COLUMNS) {
      expect(sql).toContain(`ADD COLUMN "${column}"`);
    }
  });

  it("adds the foreign keys for both snapshot references", () => {
    // The columns are useless without them, and a fresh `db:push` would create
    // them from the schema, so the migration must too.
    const sql = readMigration("0009_foundation_resolution_lifecycle.sql");
    expect(sql).toContain("foundation_violations_detection_snapshot_id_snapshots_id_fk");
    expect(sql).toContain("foundation_violations_resolution_snapshot_id_snapshots_id_fk");
  });

  it("backfills detection provenance from what already exists", () => {
    const sql = readMigration("0009_foundation_resolution_lifecycle.sql");
    // Without these, `detected_at` would claim every historical breach was
    // detected when this migration ran, and the split detection anchor would be
    // null on every row that already existed.
    expect(sql).toContain('SET "detected_at" = "created_at"');
    expect(sql).toContain('SET "first_commit_sha" = "commit_sha"');
    expect(sql).toContain('SET "latest_commit_sha" = "commit_sha"');
    expect(sql).toContain('SET "detection_snapshot_id" = "snapshot_id"');
  });

  it("invents no resolution for a row it has not verified (D1)", () => {
    const sql = readMigration("0009_foundation_resolution_lifecycle.sql");
    // The backfills touch detection columns only. `resolution_*` and `resolved_at`
    // must stay empty, because a legacy closure carries no proof and absence of
    // proof is recorded as absence.
    for (const forbidden of ["resolved_at", "resolution_method", "resolution_evidence", "resolution_note", "status"]) {
      const writes = sql
        .split(/;-->\s*statement-breakpoint|;/)
        .filter((s) => new RegExp(`\\bSET\\b[^;]*"${forbidden}"\\s*=`).test(s) || new RegExp(`"${forbidden}"\\s*=\\s*'[^']+'`).test(s));
      expect(writes).toEqual([]);
    }
  });
});

describe("the whole chain never relabels a legacy satisfied row (D1)", () => {
  it("contains no satisfied-to-resolved rewrite and no legacy_window_expiry", () => {
    // docs/20 sections 8.4 and 11.3 asked for this rewrite; decision D1
    // overrode it. If it ever reappears it would present an unproven window
    // expiry as a verified resolution, which is the exact false claim this
    // milestone exists to remove.
    for (const { file, sql } of migrationText()) {
      expect(sql, file).not.toMatch(/legacy_window_expiry/);
      expect(sql, file).not.toMatch(/SET\s+"status"\s*=\s*'resolved'/i);
      expect(sql, file).not.toMatch(/status"\s*=\s*'resolved'\s+WHERE[^;]*satisfied/i);
    }
  });

  it("keeps satisfied as a value the column can already hold", () => {
    // Nothing needs to change for `satisfied` to remain valid: the column is
    // plain text and the engine still writes it during Group B's shadow phase.
    expect(tableSchema("foundation_violations").columns.status.type).toBe("text");
    expect(tableSchema("foundation_violations").columns.status.default).toBe("'open'");
  });
});

describe("breach-cycle log (0010)", () => {
  const EVENT_COLUMNS = [
    "id",
    "violation_id",
    "project_id",
    "cycle",
    "event",
    "commit_sha",
    "method",
    "evidence",
    "note",
    "created_at",
  ];

  it("declares the table in the schema and records it in the snapshot", () => {
    expect(schemaColumnNames(foundationViolationEvents)).toEqual([...EVENT_COLUMNS].sort());
    expect(Object.keys(tableSchema("foundation_violation_events").columns).sort()).toEqual([...EVENT_COLUMNS].sort());
  });

  it("creates every column in the migration", () => {
    const sql = readMigration("0010_foundation_violation_events.sql");
    for (const column of EVENT_COLUMNS) {
      expect(sql).toContain(`"${column}"`);
    }
    expect(sql).toContain('CREATE TABLE "foundation_violation_events"');
  });

  it("requires cycle, event and both links, so an event is never unattributable", () => {
    const columns = tableSchema("foundation_violation_events").columns as Record<string, { notNull: boolean }>;
    for (const required of ["violation_id", "project_id", "cycle", "event"]) {
      expect(columns[required].notNull, required).toBe(true);
    }
  });

  it("links to the violation and to the project", () => {
    const sql = readMigration("0010_foundation_violation_events.sql");
    expect(sql).toContain("foundation_violation_events_violation_id_foundation_violations_id_fk");
    expect(sql).toContain("foundation_violation_events_project_id_projects_id_fk");
  });

  it("has RLS and an owner policy, like every other table", () => {
    // A new table without the policy would be the one place a direct Supabase
    // client could read another workspace's breach history.
    const sql = readMigration("0010_foundation_violation_events.sql");
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('CREATE POLICY "foundation_violation_events_owner_all"');
    expect(sql).toContain("auth.uid()");
  });

  it("indexes both the per-violation and the project-scoped read", () => {
    const indexes = Object.keys(tableSchema("foundation_violation_events").indexes);
    expect(indexes).toEqual([
      "foundation_violation_events_violation_idx",
      "foundation_violation_events_project_idx",
    ]);
    const sql = readMigration("0010_foundation_violation_events.sql");
    expect(sql).toContain('"violation_id","created_at"');
    expect(sql).toContain('"project_id","created_at"');
  });
});

describe("every statement survives drizzle-kit's own statement split", () => {
  // drizzle-orm reads a migration with exactly this: split the raw file text on
  // the breakpoint marker and execute every resulting element in order, with no
  // trimming, no filtering and - critically - no pop(). See
  // node_modules/drizzle-orm/migrator.js (readMigrationFiles) and
  // node_modules/drizzle-orm/pg-core/dialect.js (migrate).
  //
  // This matters because a migration's LAST statement is the one most easily
  // lost: any consumer that assumes the file ends with the marker and drops the
  // final element will silently skip it. For 0009 that statement is the
  // project/status index; for 0010 it is the RLS policy. A test that only greps
  // the file for a substring passes either way, which is why this one counts.
  function drizzleStatements(file: string): string[] {
    return readMigration(file).split("--> statement-breakpoint");
  }

  function nonEmpty(statements: string[]): string[] {
    return statements.map((s) => s.trim()).filter((s) => s.length > 0);
  }

  it("splits 0009 into all 20 statements, with the status index last", () => {
    const statements = nonEmpty(drizzleStatements("0009_foundation_resolution_lifecycle.sql"));
    // 12 ADD COLUMN + 2 FK + 4 backfill UPDATE + 2 CREATE INDEX
    expect(statements).toHaveLength(20);
    expect(statements.at(-1)).toContain('CREATE INDEX "foundation_violations_project_status_idx"');
  });

  it("splits 0010 into all 7 statements, with the RLS policy last", () => {
    const statements = nonEmpty(drizzleStatements("0010_foundation_violation_events.sql"));
    // 1 CREATE TABLE + 2 FK + 2 CREATE INDEX + 1 ENABLE RLS + 1 CREATE POLICY
    expect(statements).toHaveLength(7);
    expect(statements.at(-1)).toContain('CREATE POLICY "foundation_violation_events_owner_all"');
  });

  it("keeps the guarded index adoption in 0009 as its own statement", () => {
    // D13: this is the statement that makes the migration a no-op on a database
    // that already ran 0003, and drizzle reported exactly that when it applied.
    const guarded = nonEmpty(drizzleStatements("0009_foundation_resolution_lifecycle.sql")).filter((s) =>
      s.includes("foundation_violations_project_created_idx"),
    );
    expect(guarded).toHaveLength(1);
    expect(guarded[0]).toMatch(/CREATE INDEX IF NOT EXISTS/i);
  });

  it("applies migrations in journal order, so the ledger timestamp can only move forward", () => {
    // drizzle decides what is pending by comparing the newest applied
    // created_at against each migration's journal when, not by hash. So a
    // journal entry added with a timestamp at or below the newest applied row
    // would be silently skipped forever.
    const journal = JSON.parse(
      readFileSync(join(DRIZZLE_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: { tag: string; when: number }[] };
    const whens = journal.entries.map((e) => e.when);
    expect(whens).toEqual([...whens].sort((a, b) => a - b));
    expect(new Set(whens).size).toBe(whens.length);
    for (const entry of journal.entries) {
      expect(existsSync(join(DRIZZLE_DIR, `${entry.tag}.sql`)), entry.tag).toBe(true);
    }
  });
});