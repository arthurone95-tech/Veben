"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

const PROJECT_KEY = "veben-project";

/**
 * Remembers the last selected project and restores it on Blueprint / Drift / As-Built / History.
 * The URL keeps acting as the source of truth; persistence only fills in the
 * gap when no `project` search param is present.
 */
export function usePersistedProject({
  projects,
  projectId,
  basePath,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  basePath: "/blueprint" | "/drift" | "/as-built" | "/history";
}) {
  const router = useRouter();

  React.useEffect(() => {
    if (projectId) {
      window.localStorage.setItem(PROJECT_KEY, projectId);
      return;
    }

    const last = window.localStorage.getItem(PROJECT_KEY);
    if (last && projects.some((p) => p.id === last)) {
      const params = new URLSearchParams(window.location.search);
      params.set("project", last);
      router.replace(`${basePath}?${params.toString()}`);
    }
    // Only the identifier of the selected project matters; listed projects are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, basePath, router]);
}