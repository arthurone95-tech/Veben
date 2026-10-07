"use client";

import type { ReactNode } from "react";
import { BoxesIcon, BugIcon, RocketIcon } from "lucide-react";
import type { AsBuiltView } from "@/lib/actions/inspect";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import {
  DeploymentListItem,
  RuntimeErrorListItem,
  SnapshotListItem,
} from "@/components/as-built/as-built-rows";

export type AsBuiltSectionId = "snapshots" | "runtime-errors" | "deployments";

/** Full, uncapped As-Built section list rendered on the dedicated sub-pages.
 *  Renders the section heading above the container so it scrolls along with
 *  the content on every screen size. */
export function AsBuiltSectionContent({
  section,
  asBuilt,
  projectId,
  title,
}: {
  section: AsBuiltSectionId;
  asBuilt: AsBuiltView | null;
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
      deployments: {
        icon: RocketIcon,
        title: "No deployments yet",
        description: "Connect Vercel with a project token to track what shipped.",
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
    } else if (section === "deployments") {
      body =
        asBuilt.deployments.length === 0 ? null : (
          <ul className="divide-y divide-border">
            {asBuilt.deployments.map((d) => (
              <DeploymentListItem key={d.externalId} deployment={d} />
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
    <div className="space-y-3">
      <h1 className="font-sans text-lg font-semibold tracking-tight">{title}</h1>
      {content}
    </div>
  );
}