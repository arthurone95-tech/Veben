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
import type { TraceItem, TraceNode } from "@/lib/engine/trace";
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

const STATUS_DOT: Record<TraceNode["status"], string> = {
  ok: "var(--on-track)",
  warning: "var(--deviation)",
  empty: "var(--muted-foreground)",
  info: "var(--muted-foreground)",
};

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

const PROMPT_EVIDENCE_LABEL = "Prompt evidence";

/** Items for the Reason/Evidence node: prompt evidence lives inside the node,
 * not as a separate concept. Attached reasoning replaces the
 * "No prompt evidence captured." placeholder. */
function reasonEvidenceItems(node: TraceNode, reasoning: LoadedTrace["reasoning"]): TraceItem[] {
  const items = node.items ?? [];
  const placeholder: TraceItem = { label: PROMPT_EVIDENCE_LABEL, value: "No prompt evidence captured." };
  const index = items.findIndex((i) => i.label === PROMPT_EVIDENCE_LABEL);
  if (reasoning) {
    const attached: TraceItem = { label: PROMPT_EVIDENCE_LABEL, value: reasoning.text };
    if (index >= 0) {
      const copy = [...items];
      copy[index] = attached;
      return copy;
    }
    return [...items, attached];
  }
  if (index >= 0) return items;
  return [...items, placeholder];
}

function renderItems(items?: TraceItem[] | null) {
  if (!items || items.length === 0) return null;
  return (
    <ul className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-2.5">
      {items.map((item, i) => {
        const isPatch = item.value.startsWith("```diff");
        return (
          <li key={`${i}`} className="text-xs">
            <span className="font-medium text-foreground/80">{item.label}: </span>
            {item.href ? (
              <a
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2 hover:text-primary"
              >
                {item.value}
              </a>
            ) : isPatch ? (
              <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-[10px] leading-relaxed text-foreground/80">
                {item.value.slice("```diff\n".length, item.value.length - "\n```".length)}
              </pre>
            ) : (
              <span className="text-foreground/70">{item.value}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function TraceTimeline({ nodes, reasoning }: { nodes: TraceNode[]; reasoning?: LoadedTrace["reasoning"] | null }) {
  return (
    <ol className="space-y-0">
      {nodes.map((node, index) => (
        <li key={node.key} className="relative flex gap-3 pb-4 last:pb-0">
          {index < nodes.length - 1 ? (
            <span className="absolute left-[5px] top-4 h-[calc(100%-1rem)] w-px bg-border" aria-hidden />
          ) : null}
          <span
            className="relative mt-1.5 size-[11px] shrink-0 rounded-full ring-4 ring-background"
            style={{ backgroundColor: STATUS_DOT[node.status] }}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {node.label}
              <Badge variant="outline" className="text-[10px] normal-case">
                {node.status}
              </Badge>
            </p>
            <p className="text-xs text-muted-foreground">{node.description}</p>
            {renderItems(node.key === "reason" ? reasonEvidenceItems(node, reasoning) : node.items)}
          </div>
        </li>
      ))}
    </ol>
  );
}