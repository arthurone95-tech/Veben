/**
 * Where a signed-in user lands.
 *
 * `/overview` is workspace-level, so it is a safe destination for anyone: it
 * needs no project, which a login redirect, an OAuth callback and the
 * middleware bounce all have to guarantee. The project directory stays
 * reachable from it.
 *
 * Declared once because three separate places used to hardcode `/projects` and
 * would otherwise drift apart.
 */
export const DEFAULT_LANDING_PATH = "/overview";