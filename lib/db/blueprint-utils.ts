import { desc, eq } from "drizzle-orm";
import { blueprints } from "@/lib/db/schema";
import { db } from "@/lib/db";

export type BlueprintRow = typeof blueprints.$inferSelect;

/** The latest (highest-version) Blueprint row for a project, or null. */
export async function getLatestBlueprint(projectId: string): Promise<BlueprintRow | null> {
  const rows = await db
    .select()
    .from(blueprints)
    .where(eq(blueprints.projectId, projectId))
    .orderBy(desc(blueprints.version))
    .limit(1);
  return rows[0] ?? null;
}