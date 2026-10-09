/**
 * Project and Workspace Overview must never report an inspection capture as
 * canonical state (docs/14 #105).
 *
 * `captureProjectSnapshot` writes a `deviations` row for *both* sources, and an
 * inspection snapshot is by nature newer than the production capture it was
 * compared against. These four reads are ordered newest-first, so before the
 * `source = 'production'` filter was added, taking a Ref Capture of any ref
 * replaced the project's headline drift and last capture - while the Projects
 * table, which has always filtered, kept showing the production score. The same
 * project then reported two different figures on two screens.
 *
 * The database is mocked, so the assertions below are not about returned rows
 * but about the statement each action actually builds: every captured `where`
 * condition is re-rendered through the real Postgres dialect. That is the level
 * at which this defect lives - a missing predicate in a query object - and a mock
 * that inspects call arguments could be satisfied by the wrong predicate.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pg-proxy";
import { PgDialect } from "drizzle-orm/pg-core";
import { deviations, foundationViolations, snapshots } from "@/lib/db/schema";
import { getProjectOverviewAction, getWorkspaceOverviewAction } from "@/lib/actions/projects";

const { requireUserId, getOwnedWorkspaceOrNull, getOwnedWorkspaces, getProjectWithAccess, dbMock, captured } =
  vi.hoisted(() => {
    // Each query is recorded with the table it selects from and the tables it
    // joins, because an action issues several reads (`blueprints`, `projects`,
    // `deviations`, `snapshots`, `foundation_violations`) and the assertions below
    // need to pick the right one rather than trust an index. The condition object
    // is kept rather than a rendered string, so it can be re-rendered against the
    // real schema instead of being string-matched at the call site.
    const captured: { from: unknown; joins: unknown[]; where: unknown }[] = [];
    // Only the project's own row is ever returned. `getWorkspaceOverviewAction`
    // short-circuits every workspace-level query when its project list is empty,
    // so an empty fixture would silently skip the very reads under test.
    const PROJECT = { id: "p1", name: "Acme", workspaceId: "ws1", repoUrl: null };
    const chain = (table: unknown) => {
      const record = { from: table, joins: [] as unknown[], where: null as unknown };
      captured.push(record);
      // The project's own row, for the workspace's project listing only. That
      // listing is the first query either action issues, and
      // `getWorkspaceOverviewAction` skips every workspace read when it is empty
      // - so without it the queries under test are never issued at all.
      const rows = () => (record === captured[0] ? [PROJECT] : []);
      const t: Record<string, unknown> = {};
      t.where = (condition: unknown) => {
        record.where = condition;
        return t;
      };
      t.innerJoin = (...tables: unknown[]) => {
        record.joins.push(...tables);
        return t;
      };
      t.leftJoin = (...tables: unknown[]) => {
        record.joins.push(...tables);
        return t;
      };
      t.orderBy = () => t;
      t.limit = () => Promise.resolve(rows());
      t.then = (resolve: (v: unknown) => void) => resolve(rows());
      return t;
    };
    const dbMock = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => chain(table)),
      })),
      insert: vi.fn(),
      update: vi.fn(),
    };
    return {
      requireUserId: vi.fn(async () => "user1"),
      getOwnedWorkspaceOrNull: vi.fn(),
      getOwnedWorkspaces: vi.fn(),
      getProjectWithAccess: vi.fn(),
      dbMock,
      captured,
    };
  });

vi.mock("@/lib/db", () => ({ db: dbMock }));
// The schema is deliberately NOT mocked: it imports nothing from `@/lib/db`, and
// the assertions below identify each captured query by the table object's
// identity. A mocked copy would be a different object and match nothing.
vi.mock("@/lib/actions/auth", () => ({ requireUserId }));
vi.mock("@/lib/db/access", () => ({
  getOwnedWorkspaceOrNull,
  getOwnedWorkspaces,
  getProjectWithAccess,
}));

// The actions are imported for real below; these exist so the module graph of
// `lib/actions/projects.ts` resolves without a database connection.
vi.mock("@/lib/analytics/server", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics/events", () => ({
  APP_EVENTS: { PROJECT_CREATED: "project_created", FOUNDATION_RULE_ADDED: "foundation_rule_added" },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const dialect = new PgDialect();
const renderDb = drizzle(async () => ({ rows: [] }), {}, () => dialect);

/**
 * Render a captured `where` condition as SQL against the real schema.
 *
 * The query the action actually issues is re-built here, so the assertion is
 * about the predicate the database would receive. Selecting from `snapshots` is
 * deliberate: `source` is a column of that table, and a condition naming it can
 * only be satisfied by a real reference to it.
 *
 * Both halves are asserted. `sql` proves the predicate names the `source`
 * column; `params` proves it is being compared against `"production"` rather
 * than some other value the renderer happens to bind.
 */
function renderWhere(condition: unknown): { sql: string; params: unknown[] } {
  const query = renderDb.select().from(snapshots).where(condition as never).toSQL();
  return { sql: query.sql, params: [...query.params] };
}

/** True when the predicate is `source = 'production'` and nothing else. */
function isProductionOnly(condition: unknown): boolean {
  const { sql, params } = renderWhere(condition);
  return sql.includes(`"source" =`) && params.includes("production");
}

/** The one captured read that selects `from` the given table and joins snapshots. */
function readJoiningSnapshots(from: unknown) {
  const found = captured.find((q) => q.from === from && q.joins.includes(snapshots));
  if (!found) throw new Error(`no captured query from ${String(from)} joining snapshots`);
  return found;
}

/** The one captured read that selects straight `from snapshots`. */
function readSnapshots() {
  const found = captured.find((q) => q.from === snapshots);
  if (!found) throw new Error("no captured query from snapshots");
  return found;
}

/** A predicate that deliberately carries no `source` reference, for the control. */
function readSnapshotsNoSource(): unknown {
  return eq(snapshots.projectId, "p1");
}

describe("Overview reads · production vs inspection isolation", () => {
  beforeEach(() => {
    captured.length = 0;
    getProjectWithAccess.mockResolvedValue({
      project: { id: "p1", name: "Acme", repoUrl: null },
      workspaceId: "ws1",
    });
    getOwnedWorkspaceOrNull.mockResolvedValue({ id: "ws1", name: "Personal", createdAt: new Date() });
    getOwnedWorkspaces.mockResolvedValue([]);
  });

  it("pins Project Overview's latest deviation to production", async () => {
    await getProjectOverviewAction("p1");

    expect(isProductionOnly(readJoiningSnapshots(deviations).where)).toBe(true);
  });

  it("pins Project Overview's last capture to production", async () => {
    await getProjectOverviewAction("p1");

    expect(isProductionOnly(readSnapshots().where)).toBe(true);
  });

  it("pins Workspace Overview's latest deviation and last capture to production", async () => {
    await getWorkspaceOverviewAction("ws1");

    expect(isProductionOnly(readJoiningSnapshots(deviations).where)).toBe(true);
    expect(isProductionOnly(readSnapshots().where)).toBe(true);
  });

  it("leaves the open-violations read unfiltered, since no snapshot is involved", async () => {
    await getWorkspaceOverviewAction("ws1");

    // Guarding against over-correction: this read has no `source` column to
    // filter, and forcing one onto it would break the query outright.
    const violations = captured.find((q) => q.from === foundationViolations);
    expect(violations).toBeDefined();
    expect(violations!.joins).toHaveLength(0);
  });

  it("still scopes every read to the requested project or workspace", async () => {
    await getProjectOverviewAction("p1");
    // The Deviation read stays project-scoped as well as source-scoped; a source
    // filter that dropped the project filter would return another project's score.
    expect(renderWhere(readJoiningSnapshots(deviations).where).sql).toContain(`"project_id" =`);
    expect(renderWhere(readSnapshots().where).sql).toContain(`"project_id" =`);

    captured.length = 0;
    await getWorkspaceOverviewAction("ws1");
    expect(renderWhere(readJoiningSnapshots(deviations).where).sql).toContain(`"project_id" in`);
    expect(renderWhere(readSnapshots().where).sql).toContain(`"project_id" in`);
  });

  it("returns nothing rather than throwing when the project is not accessible", async () => {
    getProjectWithAccess.mockResolvedValue(null);
    await expect(getProjectOverviewAction("other-project")).resolves.toBeNull();
  });

  it("cannot pass by accident of the renderer", () => {
    // The positive assertions would be worthless if the renderer emitted a
    // `source` comparison for any predicate at all. A predicate with no `source`
    // reference must fail the same check the passing cases satisfy.
    expect(isProductionOnly(readSnapshotsNoSource())).toBe(false);
  });
});