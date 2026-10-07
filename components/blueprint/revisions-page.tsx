"use client";

import { GitCompareIcon } from "lucide-react";
import type { BlueprintRevision } from "@/lib/actions/blueprint";
import { EmptyState } from "@/components/shared/empty-state";
import { RevisionLogCard } from "@/components/blueprint/revision-log-card";

/** Revision Log for one project. The header chrome comes from the project layout. */
export function RevisionsPage({
  projectId,
  revisions,
}: {
  projectId: string | null;
  revisions: BlueprintRevision[];
}) {
  return (
    <div>
      {projectId ? (
        <div className="space-y-3">
          <h1 className="font-sans text-lg font-semibold tracking-tight">Revision log</h1>
          <RevisionLogCard revisions={revisions} projectId={projectId} tall />
        </div>
      ) : (
        <EmptyState
          icon={<GitCompareIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to browse its Blueprint revisions."
        />
      )}
    </div>
  );
}