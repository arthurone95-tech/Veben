"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { readStoredDefaultProject } from "@/components/shared/project-default";

const PROJECT_KEY = "veben-project";
const PROJECT_COOKIE = "veben-project";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

function writeProjectCookie(projectId: string) {
  document.cookie = `${PROJECT_COOKIE}=${encodeURIComponent(projectId)}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

/** Restores `id` into the URL when it is a valid project for this listing. */
function restoreProject(
  id: string,
  projects: { id: string; name: string }[],
  basePath: string,
  router: ReturnType<typeof useRouter>,
) {
  if (!projects.some((p) => p.id === id)) return;
  const params = new URLSearchParams(window.location.search);
  params.set("project", id);
  router.replace(`${basePath}?${params.toString()}`);
}

/**
 * Remembers the last selected project and restores it on Blueprint / Drift / As-Built / History.
 * The URL keeps acting as the source of truth; persistence only fills in the
 * gap when no `project` search param is present. The id is mirrored into a
 * cookie so, on the next visit, the server route can preload the project
 * before first paint (docs/14 — no picker flash).
 */
export function usePersistedProject({
  projects,
  projectId,
  basePath,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  basePath: string;
}) {
  const router = useRouter();

  React.useEffect(() => {
    if (projectId) {
      window.localStorage.setItem(PROJECT_KEY, projectId);
      writeProjectCookie(projectId);
      return;
    }

    const last = window.localStorage.getItem(PROJECT_KEY);
    if (last) {
      restoreProject(last, projects, basePath, router);
      return;
    }

    const def = readStoredDefaultProject();
    if (def) restoreProject(def, projects, basePath, router);
    // Only the identifier of the selected project matters; listed projects are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, basePath, router]);
}