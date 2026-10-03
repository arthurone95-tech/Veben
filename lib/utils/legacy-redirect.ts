import { cache } from "react";
import { redirect } from "next/navigation";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { listProjectsAction } from "@/lib/actions/projects";
import { resolveProjectId } from "@/lib/utils/persisted-project";
import { legacyProjectHref } from "@/lib/utils/project-paths";

/**
 * Query parameters that identify a record rather than a project, and that must
 * survive the move to project-scoped URLs so a shared link still opens the
 * record it names.
 *
 * This is an explicit allowlist, not a pass-through. Forwarding whatever arrived
 * would let a crafted link smuggle an absolute `next` target into the redirect,
 * which is an open redirect.
 */
const FORWARDED_PARAMS = ["revision", "inspection"] as const;

export type LegacySearchParams = {
  ws?: string;
  project?: string;
  revision?: string;
  inspection?: string;
};

/**
 * Resolves the project a legacy section-first URL was pointing at.
 *
 * Old links carry the project in a query parameter, so the id is only a hint: it
 * is validated against the projects of a workspace the signed-in user owns
 * before it is used.
 *
 * The two cases are deliberately different, because guessing differently would
 * either surprise the user or quietly show them the wrong project:
 *
 * - An explicit `project` that the user does not own (or a stale `ws` that no
 *   longer matches) yields null. The visitor asked for a specific project; if it
 *   is not available, the honest answer is the project directory, not a
 *   different project that happens to exist.
 * - A missing `project` may fall back to the remembered or default project, so
 *   `/drift` on its own still lands somewhere useful.
 */
export const resolveLegacyProjectId = cache(
  async (params: LegacySearchParams): Promise<string | null> => {
    const workspaces = await listWorkspacesAction();
    if (workspaces.length === 0) return null;

    // An explicitly requested workspace that is not one of the user's own is
    // treated the same as an unavailable project: no guessing.
    if (params.ws && !workspaces.some((w) => w.id === params.ws)) return null;
    const workspaceId = params.ws ?? workspaces[0].id;

    const projects = await listProjectsAction(workspaceId);
    if (params.project) {
      return projects.some((p) => p.id === params.project) ? params.project : null;
    }
    return resolveProjectId(undefined, projects);
  },
);

/**
 * Sends a legacy section-first URL to its canonical project-scoped equivalent.
 *
 * Record-specific parameters are carried across so `/blueprint/diff?project=X&revision=Y`
 * still opens revision Y after the redirect. With no project to carry, the
 * visitor goes to the directory rather than to a page that would silently fall
 * back to a different project's data.
 */
export async function redirectLegacySection(
  legacyPath: string,
  params: LegacySearchParams,
): Promise<never> {
  const projectId = await resolveLegacyProjectId(params);

  // No project to carry across: send the visitor to the directory rather than to
  // a page that would silently fall back to a different project's data.
  if (!projectId) redirect("/projects");

  const canonical = legacyProjectHref(legacyPath, projectId);
  // A legacy route with no map entry is a wiring bug, not a user state. Throwing
  // makes it fail visibly instead of quietly bouncing the visitor to /projects.
  if (!canonical) {
    throw new Error(`No canonical project route for legacy path: ${legacyPath}`);
  }

  const forwarded = new URLSearchParams();
  for (const key of FORWARDED_PARAMS) {
    const value = params[key];
    if (value) forwarded.set(key, value);
  }
  const query = forwarded.toString();

  redirect(query ? `${canonical}?${query}` : canonical);
}