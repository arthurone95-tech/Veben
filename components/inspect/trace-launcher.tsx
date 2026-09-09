"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PaperclipIcon, SearchCheckIcon, CheckCircle2Icon } from "lucide-react";
import {
  attachPromptEvidenceAction,
  createInspectionAction,
  getInspectionAction,
  resolveInspectionAction,
} from "@/lib/actions/inspect";
import type { TraceNode } from "@/lib/engine/trace";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { trackClientEvent } from "@/components/providers/posthog-provider";
import { APP_EVENTS } from "@/lib/analytics/events";
import { TraceTimeline } from "@/components/inspect/trace-timeline";

interface LoadedTrace {
  nodes: TraceNode[];
  inspectionId?: string;
  source?: string;
  createdAt?: string;
  resolved?: boolean;
  resolvedReason?: string | null;
  reasoning?: { text: string; attachedAt: string } | null;
  error?: string;
}

/**
 * Inspect launcher (docs/15 §3.3). Button opens the causal trace dialog. When
 * `inspectionId` is provided it views a stored inspection; otherwise it creates
 * a new one for the given project/deviations.
 */
export function TraceLauncher({
  projectId,
  deviationId,
  inspectionId,
  commitSha,
  variant = "outline",
  size = "default",
  children,
  disabled,
  className,
  label,
}: {
  projectId: string | null;
  deviationId?: string | null;
  inspectionId?: string | null;
  commitSha?: string | null;
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
  size?: "default" | "sm" | "xs" | "lg" | "icon" | "icon-sm";
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [trace, setTrace] = React.useState<LoadedTrace | null>(null);
  const [evidence, setEvidence] = React.useState("");
  const [evidenceOpen, setEvidenceOpen] = React.useState(false);
  const [resolveOpen, setResolveOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const launchingRef = React.useRef(false);
  const busyRef = React.useRef(false);

  async function launch() {
    if (!projectId || launchingRef.current) return;
    launchingRef.current = true;
    setOpen(true);
    setTrace(null);
    setActionError(null);
    setLoading(true);
    trackClientEvent(APP_EVENTS.INSPECT_LAUNCHED);
    try {
      if (inspectionId) {
        const row = await getInspectionAction(inspectionId);
        setTrace(
          row
            ? {
                nodes: row.nodes,
                inspectionId: row.id,
                source: row.source,
                createdAt: row.createdAt,
                resolved: row.resolved,
                resolvedReason: row.resolvedReason,
                reasoning: row.reasoning,
              }
            : { nodes: [], error: "Inspection not found." },
        );
      } else {
        const result = await createInspectionAction(projectId, deviationId, commitSha);
        if (result.ok) {
          setTrace({ nodes: result.trace.nodes, inspectionId: result.inspection.id, source: "drift" });
        } else {
          setTrace({ nodes: [], error: result.error });
        }
      }
    } catch {
      setTrace({ nodes: [], error: "Could not load the trace." });
    } finally {
      launchingRef.current = false;
      setLoading(false);
    }
  }

  async function saveEvidence() {
    if (!trace?.inspectionId || !evidence.trim() || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const result = await attachPromptEvidenceAction(trace.inspectionId, evidence.trim());
      if (result.ok) {
        const attachedAt = new Date().toISOString();
        setTrace((prev) =>
          prev ? { ...prev, reasoning: { text: evidence.trim(), attachedAt } } : prev,
        );
        setEvidenceOpen(false);
        setEvidence("");
        router.refresh();
      } else {
        setActionError(result.error);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function saveResolution() {
    if (!trace?.inspectionId || !reason.trim() || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const result = await resolveInspectionAction(trace.inspectionId, reason.trim());
      if (result.ok) {
        const resolvedReason = reason.trim();
        setTrace((prev) => (prev ? { ...prev, resolved: true, resolvedReason } : prev));
        setResolveOpen(false);
        setReason("");
        router.refresh();
      } else {
        setActionError(result.error);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={launch}
        disabled={disabled || !projectId || loading}
        className={className}
        aria-label={label}
        title={label}
      >
        <SearchCheckIcon />
        {children}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader className="gap-1">
            <DialogTitle className="flex items-center gap-2">
              Inspect
              {trace?.resolved ? (
                <Badge variant="outline" className="text-on-track">
                  Resolved
                </Badge>
              ) : trace?.source ? (
                <Badge variant="outline">{trace.source} source</Badge>
              ) : null}
            </DialogTitle>
            <DialogDescription>
              Causal trace: Intent → Reason/Evidence → Code → Deployment → Runtime Error.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              Building the trace…
            </div>
          ) : trace?.error ? (
            <p className="text-sm text-destructive">{trace.error}</p>
          ) : trace ? (
            <TraceTimeline nodes={trace.nodes} reasoning={trace.reasoning} />
          ) : null}

          {actionError ? <p className="text-sm text-destructive">{actionError}</p> : null}

          {trace?.inspectionId && !trace.resolved ? (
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

          {trace?.resolved && trace.resolvedReason ? (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Resolution
              </p>
              <p className="text-sm">{trace.resolvedReason}</p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}