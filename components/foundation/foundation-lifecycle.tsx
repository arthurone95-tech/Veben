"use client";

import * as React from "react";
import {
  ArchiveIcon,
  CheckCircle2Icon,
  CircleDotIcon,
  Loader2Icon,
  RotateCcwIcon,
  ShieldAlertIcon,
} from "lucide-react";
import {
  getFoundationLifecycleAction,
  type FoundationLifecycleEventKind,
  type FoundationLifecycleEventView,
} from "@/lib/actions/foundation";
import { relativeTime } from "@/lib/utils/relative-time";
import { cn } from "cn";

/**
 * How each recorded transition is presented.
 *
 * The five kinds are kept visually distinct because collapsing them is how a
 * lifecycle becomes unreadable: an attempt that was refused must not look like
 * a resolution, and a reopen must not look like a first detection. Each entry
 * therefore carries its own icon, its own label and its own tone, and the
 * `resolution_attempted` tone is deliberately neutral - it records a decision
 * that was considered and declined, which is neither a success nor a failure.
 */
const EVENT_PRESENTATION: Record<
  FoundationLifecycleEventKind,
  { label: string; icon: React.ComponentType<{ className?: string }>; tone: string; dot: string }
> = {
  detected: {
    label: "Detected",
    icon: ShieldAlertIcon,
    tone: "text-destructive",
    dot: "bg-destructive",
  },
  resolution_attempted: {
    label: "Resolution attempted",
    icon: CircleDotIcon,
    tone: "text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  resolved: {
    label: "Resolved",
    icon: CheckCircle2Icon,
    tone: "text-on-track",
    dot: "bg-on-track",
  },
  reopened: {
    label: "Reopened",
    icon: RotateCcwIcon,
    tone: "text-deviation",
    dot: "bg-deviation",
  },
  superseded: {
    label: "Superseded",
    icon: ArchiveIcon,
    tone: "text-muted-foreground",
    dot: "bg-muted-foreground",
  },
  // A stored event the writers no longer produce. Shown as unrecognised rather
  // than folded into a known transition, so a new engine event cannot be read
  // here as a resolution or as a first detection.
  unknown: {
    label: "Unrecognised event",
    icon: CircleDotIcon,
    tone: "text-muted-foreground",
    dot: "bg-muted-foreground",
  },
};

/** One entry in the trail. */
function LifecycleEntry({ event }: { event: FoundationLifecycleEventView }) {
  const presentation = EVENT_PRESENTATION[event.event];
  const Icon = presentation.icon;
  return (
    <li className="flex items-start gap-3 py-2" data-testid={`lifecycle-event-${event.event}`}>
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center" aria-hidden>
        <Icon className={cn("size-4", presentation.tone)} />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("text-sm font-medium capitalize", presentation.tone)}>
            {presentation.label}
          </span>
          {event.cycle > 1 ? (
            <span className="text-[11px] text-muted-foreground">Cycle {event.cycle}</span>
          ) : null}
          {event.method ? (
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {event.method}
            </span>
          ) : null}
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            {relativeTime(event.createdAt)}
          </span>
        </div>
        {event.note ? <p className="text-xs text-muted-foreground">{event.note}</p> : null}
        {event.commitSha ? (
          <p className="truncate font-mono text-[11px] text-muted-foreground">
            {event.commitSha.slice(0, 7)}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The append-only lifecycle trail of one breach cycle.
 *
 * Loaded on demand rather than with the page: the violations list is uncapped,
 * so fetching a trail per row would mean a query per open breach to render
 * something most readers never open. The events themselves come from a table
 * with no update or delete path, so this list can only grow.
 *
 * `projectId` is not used to authorize anything - the action derives the
 * project from the violation row - but it is taken as a prop so a result that
 * arrives after the viewer switched projects is dropped instead of painting the
 * previous project's events under the new project. The route already remounts
 * this subtree on a switch; this is the second line for an in-flight request.
 */
export function FoundationLifecycle({
  violationId,
  rule,
  projectId,
}: {
  violationId: string;
  rule: string;
  projectId: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [events, setEvents] = React.useState<FoundationLifecycleEventView[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // The project this component is currently rendering for. A fetch started under
  // a different value is stale the moment it resolves.
  const currentProjectId = React.useRef(projectId);
  currentProjectId.current = projectId;

  async function load() {
    const requestedFor = currentProjectId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await getFoundationLifecycleAction(violationId);
      // A project switch happened while this was in flight: the events belong to
      // the previous project and must not be shown under the new one.
      if (requestedFor !== currentProjectId.current) return;
      if (result.state === "unauthorized") {
        setError("Veben did not return this cycle's history for the selected project.");
        setEvents(null);
        return;
      }
      setEvents(result.state === "events" ? result.events : []);
    } catch {
      if (requestedFor !== currentProjectId.current) return;
      setError("This cycle's history is unavailable right now.");
      setEvents(null);
    }
    setLoading(false);
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && events === null && !loading) void load();
  }

  return (
    <div className="border-t border-border pt-2" data-testid="foundation-lifecycle">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={`lifecycle-${violationId}`}
        className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        {loading ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
        {open ? "Hide lifecycle" : "Show lifecycle"}
        <span className="sr-only"> for {rule}</span>
      </button>

      {open ? (
        <div id={`lifecycle-${violationId}`} className="mt-1">
          {error ? (
            <p className="py-2 text-xs text-destructive">{error}</p>
          ) : events === null ? (
            loading ? (
              <p className="py-2 text-xs text-muted-foreground">Loading history...</p>
            ) : null
          ) : events.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground" data-testid="lifecycle-empty">
              No lifecycle events were recorded for this cycle.
            </p>
          ) : (
            <ol className="divide-y divide-border" data-testid="lifecycle-events">
              {events.map((event) => (
                <LifecycleEntry key={event.id} event={event} />
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </div>
  );
}
