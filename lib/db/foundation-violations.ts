/**
 * The one-open-violation invariant, in one place.
 *
 * `foundation_violations_one_open_idx` is a *partial* unique index
 * (`foundation_id WHERE status = 'open'`), so an insert that must respect it
 * has to name that exact arbiter. Two failure modes make this worth isolating:
 *
 *   - a target-less `onConflictDoNothing()` discards *every* conflict, so a
 *     foreign-key failure returned zero rows and the rule was reported as
 *     cleanly not-violated (docs/14 #67);
 *   - a target without the partial predicate does not match the index, so the
 *     invariant is enforced by nothing.
 *
 * Group B inserts a new row per breach cycle and relies on this too, so the
 * arbiter is exported rather than written inline at each call site.
 */

import { sql } from "drizzle-orm";
import { foundationViolations } from "./schema";

/** Conflict target for "keep exactly one open violation per Foundation rule". */
export const oneOpenViolationConflict = {
  target: foundationViolations.foundationId,
  where: sql`status = 'open'`,
} as const;
