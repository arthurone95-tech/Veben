"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  GitCommitIcon,
  Loader2Icon,
  PaperclipIcon,
  SearchCheckIcon,
} from "lucide-react";
import {
  attachPromptEvidenceAction,
  resolveInspectionAction,
  type InspectionPageView,
} from "@/lib/actions/inspect";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/shared/empty-state";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { TraceTimeline } from "@/components/inspect/trace-timeline";

export function InspectPage({
  projects,
  projectId,
  projectName,
  data,
  workspaceId,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  projectName: string | null;
  data: InspectionPageView | null;
  workspaceId: string | null;
}) {
  const router = useRouter();
  const driftUrl = `/drift?${workspaceId ? `ws=${encodeURIComponent(workspaceId)}&` : ""}project=${projectId ?? ""}`;
  const [evidence, setEvidence] = React.useState("");
  const [evidenceOpen, setEvidenceOpen] = React.useState(false);
  const [resolveOpen, setResolveOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [resolved, setResolved] = React.useState(data?.resolved ?? false);
  const [resolvedReason, setResolvedReason] = React.useState<string | null>(data?.resolvedReason ?? null);
  const [reasoning, setReasoning] = React.useState(data?.reasoning ?? null);

  // The route is reused across inspections; keep local mutation state in sync
  // when the inspection being viewed changes.
  const inspectionKey = data?.id ?? null;
  React.useEffect(() => {
    setResolved(data?.resolved ?? false);
    setResolvedReason(data?.resolvedReason ?? null);
    setReasoning(data?.reasoning ?? null);
    setEvidence("");
    setEvidenceOpen(false);
    setResolveOpen(false);
    setReason("");
    setActionError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectionKey]);

  async function saveEvidence() {
    if (!data?.id || !evidence.trim() || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await attachPromptEvidenceAction(data.id, evidence.trim());
      if (result.ok) {
        setReasoning({ text: evidence.trim(), attachedAt: new Date().toISOString() });
        setEvidenceOpen(false);
        setEvidence("");
        router.refresh();
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveResolution() {
    if (!data?.id || !reason.trim() || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await resolveInspectionAction(data.id, reason.trim());
      if (result.ok) {
        setResolved(true);
        setResolvedReason(reason.trim());
        setResolveOpen(false);
        setReason("");
        router.refresh();
      } else {
        setActionError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={driftUrl} />}>
              <ArrowLeftIcon />
              Back to Drift
            </Button>
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Inspect</h1>
          </div>
          <ProjectPicker projects={projects} value={projectId} basePath="/drift" />
        </div>
        <EmptyState
          icon={<SearchCheckIcon className="size-6" />}
          title="Inspection not found"
          description="The inspection you opened could not be found for this project."
          action={
            <Button variant="outline" nativeButton={false} render={<Link href={driftUrl} />}>
              <ArrowLeftIcon />
              Back to Drift
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={driftUrl} />}>
            <ArrowLeftIcon />
            Back to Drift
          </Button>
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Inspect</h1>
          {projectName ? <Badge variant="outline">{projectName}</Badge> : null}
        </div>
        <ProjectPicker projects={projects} value={projectId} basePath="/drift" />
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-lg font-medium">Inspection</CardTitle>
            <Badge variant="outline">{data.source} source</Badge>
            {resolved ? (
              <Badge variant="outline" className="text-on-track">
                Resolved
              </Badge>
            ) : (
              <Badge variant="outline">Open</Badge>
            )}
          </div>
          <CardDescription>
            Causal trace: Intent → Reason/Evidence → Code → Deployment → Runtime Error.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.commit ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
              <GitCommitIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {data.commit.sha.slice(0, 7)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{data.commit.message}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{data.commit.author}</span>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Inspected {new Date(data.createdAt).toLocaleString()}
            {data.resolvedAt ? ` · resolved ${new Date(data.resolvedAt).toLocaleString()}` : ""}
          </p>

          {actionError ? <p className="text-sm text-destructive">{actionError}</p> : null}

          {!resolved ? (
            <div className="flex flex-wrap gap-2">
              {!evidenceOpen ? (
                <Button variant="outline" size="sm" onClick={() => setEvidenceOpen(true)}>
                  <PaperclipIcon />
                  Attach prompt evidence
                </Button>
              ) : (
                <div className="w-full space-y-2">
                  <Textarea
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                    placeholder="Paste the original prompt or reasoning behind this change (optional)."
                    className="min-h-20"
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEvidenceOpen(false)} disabled={busy}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={saveEvidence} disabled={busy || !evidence.trim()}>
                      {busy ? <Loader2Icon className="animate-spin" /> : null}
                      Save
                    </Button>
                  </div>
                </div>
              )}
              {!resolveOpen ? (
                <Button variant="destructive" size="sm" onClick={() => setResolveOpen(true)}>
                  <CheckCircle2Icon />
                  Resolve inspection
                </Button>
              ) : (
                <div className="w-full space-y-2">
                  <Textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="What resolved this deviation?"
                    className="min-h-16"
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setResolveOpen(false)} disabled={busy}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={saveResolution} disabled={busy || !reason.trim()}>
                      {busy ? <Loader2Icon className="animate-spin" /> : null}
                      Mark resolved
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {resolved && resolvedReason ? (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Resolution
              </p>
              <p className="text-sm">{resolvedReason}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-medium">Causal Trace</CardTitle>
          <CardDescription>How this commit drifted from the Blueprint.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.nodes.length > 0 ? (
            <TraceTimeline nodes={data.nodes} reasoning={reasoning} />
          ) : (
            <p className="text-sm text-muted-foreground">No trace data was captured for this inspection.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}