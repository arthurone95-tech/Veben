"use client";

import type { ReactNode } from "react";
import { BoxesIcon, BugIcon, GitCommitIcon, RocketIcon, ScanSearchIcon } from "lucide-react";
import type { AsBuiltView, InspectionRow } from "@/lib/actions/inspect";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import {
  CommitListItem,
  DeploymentListItem,
  InspectionListItem,
  RuntimeErrorListItem,
  SnapshotListItem,
} from "@/components/as-built/as-built-rows";

export type AsBuiltSectionId =
  | "snapshots"
  | "runtime-errors"
  | "inspections"
  | "deployments"
  | "recent-commits";

/** Full, uncapped As-Built section list rendered on the dedicated sub-pages.
 *  Renders the section heading above the container so it scrolls along with
 *  the content on every screen size. */
export function AsBuiltSectionContent({
  section,
  asBuilt,
  inspections,
  projectId,
  title,
}: {
  section: AsBuiltSectionId;
  asBuilt: AsBuiltView | null;
  inspections: InspectionRow[];
  projectId: string;
  title: string;
}) {
  const emptyBySection: Record<AsBuiltSectionId, { icon: typeof BoxesIcon; title: string; description: string }> =
    {
      snapshots: {
        icon: BoxesIcon,
        title: "No deployment yet",
        description: "Connect GitHub and capture — each capture records an As-Built snapshot here.",
      },
      "runtime-errors": {
        icon: BugIcon,
        title: "No errors in the selected release",
        description: "Connect Sentry to trace runtime behavior per release.",
      },
      inspections: {
        icon: ScanSearchIcon,
        title: "No inspections yet",
        description:
          "Run Inspect when drift crosses the major threshold to trace the causal chain.",
      },
      deployments: {
        icon: RocketIcon,
        title: "No deployments yet",
        description: "Connect Vercel with a project token to track what shipped.",
      },
      "recent-commits": {
        icon: GitCommitIcon,
        title: "No commits captured",
        description: "Connect GitHub to pull the commit history this project was built from.",
      },
    };

  let content: ReactNode;
  if (!asBuilt) {
    content = (
      <EmptyState
        icon={<BoxesIcon className="size-6" />}
        title="No As-Built data yet"
        description="Capture a snapshot to populate this section."
      />
    );
  } else {
    let body: ReactNode = null;
    if (section === "snapshots") {
      body =
        asBuilt.snapshots.length === 0 ? null : (
          <ol className="divide-y divide-border">
            {asBuilt.snapshots.map((snapshot) => (
              <SnapshotListItem key={snapshot.id} snapshot={snapshot} projectId={projectId} />
            ))}
          </ol>
        );
    } else if (section === "runtime-errors") {
      body =
        asBuilt.errorGroups.length === 0 ? null : (
          <ul className="divide-y divide-border">
            {asBuilt.errorGroups.map((g) => (
              <RuntimeErrorListItem key={g.id} error={g} projectId={projectId} />
            ))}
          </ul>
        );
    } else if (section === "inspections") {
      body =
        inspections.length === 0 ? null : (
          <ul className="divide-y divide-border">
            {inspections.map((row) => (
              <InspectionListItem key={row.id} row={row} projectId={projectId} />
            ))}
          </ul>
        );
    } else if (section === "deployments") {
      body =
        asBuilt.deployments.length === 0 ? null : (
          <ul className="divide-y divide-border">
            {asBuilt.deployments.map((d) => (
              <DeploymentListItem key={d.externalId} deployment={d} />
            ))}
          </ul>
        );
    } else {
      body =
        asBuilt.commits.length === 0 ? null : (
          <ul className="divide-y divide-border">
            {asBuilt.commits.map((c) => (
              <CommitListItem key={c.sha} commit={c} />
            ))}
          </ul>
        );
    }

    const { icon: EmptyIcon, title: emptyTitle, description: emptyDesc } = emptyBySection[section];
    content =
      body === null ? (
        <EmptyState icon={<EmptyIcon className="size-6" />} title={emptyTitle} description={emptyDesc} />
      ) : (
        <Card>
          <CardContent className="p-6">{body}</CardContent>
        </Card>
      );
  }

  return (
    <div className="space-y-4">
      <h1 className="font-sans text-2xl font-semibold tracking-tight">{title}</h1>
      {content}
    </div>
  );
}