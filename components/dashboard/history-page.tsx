"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ActivityIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  GitCommitIcon,
  HistoryIcon,
  Loader2Icon,
  ShieldAlertIcon,
  TextCursorIcon,
  TrendingUpIcon,
  RefreshCwIcon,
  SearchCheckIcon,
  ExternalLink,
} from "lucide-react";
import { cn } from "cn";
import {
  Button,
} from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/empty-state";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { StatusBanner } from "@/components/shared/status-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { HistoryEvent } from "@/lib/actions/history";
import { createInspectionAction } from "@/lib/actions/inspect";

export function HistoryPage({
  projects,
  projectId,
  history,
  hasWorkspace,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  history: HistoryEvent[];
  hasWorkspace: boolean;
  workspaceId: string | null;
}) {
  const router = useRouter();
  // Fix: Explicitly type the basePath to avoid TypeScript issues
  const basePath: "/blueprint" | "/drift" | "/as-built" | "/history" = "/history";
  usePersistedProject({ projects, projectId, basePath });
  const [filter, setFilter] = React.useState<HistoryFilter>("all");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 320);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleRefetch = async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      // In a real implementation, we would refetch the data
      // For now, we'll just refresh the page
      router.refresh();
    } catch (err) {
      setError("Failed to load history");
    } finally {
      setLoading(false);
    }
  };

  // Handler functions for navigation
  const handleInspect = (deviationId: string | null, inspectionId: string) => {
    if (!projectId || !workspaceId) return;
    // Navigate to inspection detail page
    const params = new URLSearchParams({
      ws: workspaceId,
      project: projectId,
      inspection: inspectionId,
    });
    router.push(`/drift/inspect?${params.toString()}`);
  };

  const [creatingInspection, setCreatingInspection] = React.useState<string | null>(null);

  const handleInspectDeviation = async (deviationId: string | null) => {
    if (!projectId || !workspaceId || !deviationId) return;
    if (creatingInspection) return;
    setCreatingInspection(deviationId);
    try {
      const result = await createInspectionAction(projectId, deviationId);
      if (!result.ok) return;
      const params = new URLSearchParams({
        ws: workspaceId,
        project: projectId,
        inspection: result.inspection.id,
      });
      router.push(`/drift/inspect?${params.toString()}`);
    } finally {
      setCreatingInspection(null);
    }
  };

  const handleViewRevisionDiff = (revisionId: string) => {
    if (!projectId || !workspaceId) return;
    // Navigate to revision diff page
    const params = new URLSearchParams({
      ws: workspaceId,
      project: projectId,
      revision: revisionId,
    });
    router.push(`/blueprint/diff?${params.toString()}`);
  };

  const filteredHistory = history.filter((event) => {
    if (filter === "all") return true;
    return event.type === filter;
  });

  if (!hasWorkspace) {
    return (
      <EmptyState
        icon={<HistoryIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project to start viewing history."
      />
    );
  }

  if (!projectId) {
    return (
      <div className="space-y-6">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">History</h1>
        <ProjectPicker projects={projects} value={null} basePath={basePath} />
        <EmptyState
          icon={<HistoryIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to view its history."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">History</h1>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Filter history"
              className={cn(
                "flex items-center gap-2 border border-input bg-background px-3 py-2 text-sm rounded-md",
                filter === "all" && "bg-muted"
              )}
            >
              {filter === "all" ? (
                <span>All</span>
              ) : (
                <span>
                  {filter === "revision" && "Revisions"}
                  {filter === "inspection" && "Inspections"}
                  {filter === "deviation" && "Deviations"}
                  {filter === "foundation" && "Foundation"}
                  {filter === "commit" && "Commits"}
                </span>
              )}
              <ChevronDownIcon className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right">
              <DropdownMenuItem
                onClick={() => setFilter("all")}
                className={cn(
                  filter === "all" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                All
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setFilter("revision")}
                className={cn(
                  filter === "revision" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                Revisions
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setFilter("inspection")}
                className={cn(
                  filter === "inspection" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                Inspections
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setFilter("deviation")}
                className={cn(
                  filter === "deviation" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                Deviations
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setFilter("foundation")}
                className={cn(
                  filter === "foundation" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                Foundation
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setFilter("commit")}
                className={cn(
                  filter === "commit" && "bg-accent text-accent-foreground",
                  "text-sm"
                )}
              >
                Commits
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <ProjectPicker projects={projects} value={projectId} basePath={basePath} />
      </div>

      {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

      {loading && !history.length ? (
        <div className="space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : filteredHistory.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon className="size-6" />}
          title="No history yet"
          description={
            filter === "all"
              ? "No history events found for this project."
              : `No ${filter} found for this project.`
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredHistory.map((event) => (
            <HistoryEventCard
              key={event.id}
              event={event}
              onInspect={handleInspect}
              onInspectDeviation={handleInspectDeviation}
              creatingInspection={creatingInspection}
              onViewRevisionDiff={handleViewRevisionDiff}
            />
          ))}
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={handleRefetch} className="ml-2">
          {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {showScrollTop ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll to top"
          className="fixed right-5 bottom-5 z-40 inline-flex size-10 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-md transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowUpIcon className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

type HistoryFilter = "all" | "revision" | "inspection" | "deviation" | "foundation" | "commit";

interface HistoryEventCardProps {
  event: HistoryEvent;
  onInspect: (deviationId: string | null, inspectionId: string) => void;
  onInspectDeviation: (deviationId: string | null) => void;
  creatingInspection: string | null;
  onViewRevisionDiff: (revisionId: string) => void;
}

function HistoryEventCard({
  event,
  onInspect,
  onInspectDeviation,
  creatingInspection,
  onViewRevisionDiff,
}: HistoryEventCardProps) {
  const getTypeInfo = (type: HistoryEvent["type"]) => {
    switch (type) {
      case "revision":
        return {
          label: "Revision",
          icon: TextCursorIcon,
          color: "bg-primary/15 text-primary",
        };
      case "inspection":
        return {
          label: "Inspection",
          icon: ShieldAlertIcon,
          color: "bg-muted text-muted-foreground",
        };
      case "deviation":
        return {
          label: "Deviation",
          icon: TrendingUpIcon,
          color: "bg-deviation/15 text-deviation",
        };
      case "foundation":
        return {
          label: "Foundation",
          icon: ShieldAlertIcon,
          color: "bg-destructive/15 text-destructive",
        };
      case "commit":
        return {
          label: "Commit",
          icon: GitCommitIcon,
          color: "bg-on-track/15 text-on-track",
        };
      default:
        return {
          label: "Event",
          icon: HistoryIcon,
          color: "bg-muted text-muted-foreground",
        };
      }
    };

  const { label, icon, color } = getTypeInfo(event.type);

  const titleHasLabel = event.title.toLowerCase().startsWith(label.toLowerCase());

  const actions = (
    <div className="flex items-center gap-1 text-xs">
      {event.type === "inspection" && event.inspectionData && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            // Navigate to inspection detail page
            const deviationId = event.inspectionData?.deviationId ?? null;
            onInspect(deviationId, event.id);
          }}
          disabled={!event.inspectionData}
          aria-label="Open inspection"
          title="Open inspection"
        >
          <SearchCheckIcon className="h-3 w-3" />
        </Button>
      )}
      {event.type === "revision" && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => {
            // Navigate to revision diff page
            onViewRevisionDiff(event.id);
          }}
          aria-label="Open revision diff"
          title="Open revision diff"
        >
          <ExternalLink className="h-3 w-3" />
        </Button>
      )}
      {event.type === "deviation" && event.deviationData && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onInspectDeviation(event.id)}
          disabled={creatingInspection !== null}
          aria-label="Inspect this deviation"
          title="Inspect this deviation"
        >
          {creatingInspection === event.id ? (
            <Loader2Icon className="h-3 w-3 animate-spin" />
          ) : (
            <SearchCheckIcon className="h-3 w-3" />
          )}
        </Button>
      )}
    </div>
  );

  return (
    <div className="border border-border bg-background p-3 rounded-lg">
      <div className="flex items-start gap-3 lg:flex-nowrap lg:items-center">
        <div className="flex-shrink-0">
          <div className={cn(color, "h-7 w-7 flex items-center justify-center rounded-full shrink-0")}>
            {React.createElement(icon, { className: "size-3.5" })}
          </div>
        </div>
        {/* Small screens keep the stacked layout: label/time, title, description, actions. */}
        <div className="min-w-0 flex-1 space-y-1 lg:hidden">
          <div className="flex items-center justify-between gap-2">
            {!titleHasLabel && (
              <h2 className="font-sans text-base font-semibold">{label}</h2>
            )}
            <time className="shrink-0 text-xs text-muted-foreground">
              {new Date(event.timestamp).toLocaleString()}
            </time>
          </div>
          <p className="truncate text-sm">{event.title}</p>
          {event.description && (
            <p className="truncate text-xs text-muted-foreground">{event.description}</p>
          )}
          {actions}
        </div>
        {/* Large screens collapse into a single compact horizontal row. */}
        <div className="hidden min-w-0 flex-1 items-center gap-3 lg:flex">
          {!titleHasLabel && (
            <h2 className="font-sans text-sm font-semibold shrink-0">{label}</h2>
          )}
          <p className="truncate text-sm">{event.title}</p>
          {event.description && (
            <p className="truncate text-xs text-muted-foreground">{event.description}</p>
          )}
        </div>
        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          <time className="shrink-0 text-xs text-muted-foreground">
            {new Date(event.timestamp).toLocaleString()}
          </time>
          {actions}
        </div>
      </div>
    </div>
  );
}