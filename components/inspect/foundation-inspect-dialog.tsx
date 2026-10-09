"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  FileTextIcon,
  Loader2Icon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from "lucide-react";
import {
  getFoundationInspectAction,
  resolveFoundationViolationAction,
  type FoundationInspectView,
} from "@/lib/actions/foundation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { StatusBanner } from "@/components/shared/status-banner";
import { FoundationLifecycle } from "@/components/foundation/foundation-lifecycle";
import {
  AutomaticProof,
  BranchesExamined,
  CommitsSection,
  CoverageNote,
  DiffsSection,
  EvidenceSection as Section,
} from "@/components/foundation/foundation-evidence";
import { relativeTime } from "@/lib/utils/relative-time";
import { MIN_REASON_LENGTH } from "@/components/foundation/foundation-resolution-dialog";

/**
 * Foundation Inspect: what the evaluator found, not a Deviation causal trace.
 *
 * The generic `TraceLauncher` answers "why did this project drift?" - Intent,
 * Reason, Code, Deployment, Runtime Error. None of that is how a Foundation
 * breach is established. A Foundation violation exists because the Foundation
 * evaluator read the repository and returned `violated`, so this dialog leads
 * with the rule, the verdict, the evaluator, and the evidence it produced.
 *
 * Two things it deliberately does **not** carry over from the Deviation dialog:
 *
 * - **No "Resolve inspection".** That control resolves a *Deviation inspection*
 *   and reads "what resolved this deviation?". A Foundation violation is closed
 *   only by Veben's own current-state verification, and exposing a resolve
 *   button here would imply a person can verify the repository. Dismiss is the
 *   only human action, it keeps its authorized server action, and it means
 *   "I am not treating this detection as an active breach" - never "I fixed it".
 * - **No "Attach prompt evidence".** That attaches reasoning to a Deviation
 *   inspection and has no meaning for an evaluator verdict.
 *
 * The Deviation `TraceLauncher` is untouched and still owns the causal trace.
 */

const STATUS_LABEL: Record<string, string> = {
  open: "Open",
  resolved: "Resolved",
  superseded: "Superseded",
  satisfied: "Closed, no proof",
};

// `Section` is the shared evidence group, so this dialog and the violations page
// frame their evidence identically.

export function FoundationInspectDialog({
  violationId,
  projectId,
  rule,
  open,
  onOpenChange,
}: {
  violationId: string;
  projectId: string;
  rule: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [view, setView] = React.useState<FoundationInspectView | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dismissOpen, setDismissOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDismissOpen(false);
    setReason("");
    setActionError(null);
    void (async () => {
      try {
        const result = await getFoundationInspectAction(projectId, violationId);
        if (cancelled) return;
        if (!result) {
          setView(null);
          setError("Veben did not return this violation for the selected project.");
          return;
        }
        setView(result);
      } catch {
        if (!cancelled) {
          setView(null);
          setError("This violation's evidence could not be read right now.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, projectId, violationId]);

  async function dismiss() {
    if (!reason.trim() || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      // The same authorized action the violations page uses. Reused rather than
      // reimplemented so project isolation and the authorization order stay in
      // one place.
      const result = await resolveFoundationViolationAction(violationId, reason.trim(), "dismissed");
      if (result.ok) {
        setDismissOpen(false);
        setReason("");
        router.refresh();
      } else {
        setActionError(
          result.code === "conflict"
            ? result.error
            : result.code === "unauthorized" || result.code === "not_found"
              ? "Veben did not find that violation in the selected project."
              : result.code === "invalid"
                ? result.error
                : "That decision could not be recorded right now.",
        );
      }
    } catch {
      setActionError("That decision could not be recorded right now.");
    } finally {
      setBusy(false);
    }
  }

  const trimmed = reason.trim();
  const tooShort = trimmed.length < MIN_REASON_LENGTH;
  const dismissed = view?.closure?.method === "human_dismissed";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="gap-1">
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlertIcon className="size-4 text-destructive" />
            Inspect Foundation violation
            {view ? (
              <Badge variant={view.status === "open" ? "destructive" : "outline"}>
                {STATUS_LABEL[view.status] ?? view.status}
              </Badge>
            ) : null}
            {view && view.cycle > 1 ? (
              <Badge variant="secondary">Cycle {view.cycle}</Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            What the Foundation evaluator found for this rule, and the evidence behind the verdict.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Reading the recorded evidence…
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : view ? (
          <div className="space-y-4">
            {/* 1. The rule, and what the system believes about it right now. */}
            <Section title="Rule">
              <p className="text-sm font-medium break-words" data-testid="rule">
                {view.rule}
              </p>
              {view.isRuleActive === false ? (
                <p className="text-xs text-muted-foreground">
                  The rule behind this breach is currently paused, so it is parked rather than
                  reported as an active breach.
                </p>
              ) : view.isRuleActive === null ? (
                <p className="text-xs text-muted-foreground">
                  The Foundation rule was deleted, so this breach is historical.
                </p>
              ) : null}
              {view.closure ? (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {dismissed ? (
                    <XCircleIcon className="size-3.5 shrink-0" />
                  ) : (
                    <ShieldCheckIcon className="size-3.5 shrink-0" />
                  )}
                  {dismissed
                    ? "Dismissed as a false positive. This records that the detection was not treated as an active breach; it is not a claim that the repository was checked or fixed."
                    : view.closure.method === "current_state"
                      ? "Veben verified the current repository state and no longer found the violation."
                      : view.closure.method === "satisfied"
                        ? "Closed by an earlier scan, with no verification proof recorded."
                        : "Closed by a person's decision."}
                  {view.closure.resolvedAt
                    ? ` ${relativeTime(view.closure.resolvedAt)}.`
                    : ""}
                </p>
              ) : null}
              {view.closure?.note ? (
                <p className="text-xs text-muted-foreground">Reason given: {view.closure.note}</p>
              ) : null}
            </Section>

            {/* 2. The verdict, and why the evaluator reached it. Named as the
                Foundation evaluator so it is never read as a Blueprint match. */}
            <Section title="Verdict">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                {view.verdict ? (
                  <Badge variant={view.verdict === "violated" ? "destructive" : "outline"}>
                    {view.verdict}
                  </Badge>
                ) : null}
                {view.method ? <span className="text-muted-foreground">by {view.method}</span> : null}
                {view.evaluator ? (
                  <span className="text-muted-foreground">
                    Evaluator: <span className="font-mono text-xs">{view.evaluator}</span>
                  </span>
                ) : null}
              </p>
              {view.summary ? (
                <p className="text-sm text-muted-foreground">{view.summary}</p>
              ) : null}
              {view.detectedAt ? (
                <p className="text-xs text-muted-foreground">
                  Detected {relativeTime(view.detectedAt)}
                </p>
              ) : null}
              <CoverageNote view={view} />
            </Section>

            {/* 3. The files that concretely support the verdict. */}
            {view.matchedFiles.length > 0 ? (
              <Section title="Matched files" icon={<FileTextIcon className="size-3.5" />}>
                <ul className="flex flex-wrap gap-1">
                  {view.matchedFiles.map((path) => (
                    <li
                      key={path}
                      className="inline-flex max-w-full items-center gap-1 truncate rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-[11px] text-destructive/90"
                    >
                      <FileTextIcon className="size-3 shrink-0" />
                      {path}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {view.examinedPaths.length > 0 ? (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  Paths examined ({view.examinedPaths.length})
                </summary>
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {view.examinedPaths.map((path) => (
                    <li
                      key={path}
                      className="inline-flex items-center gap-1 truncate rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                    >
                      {path}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            {/* 4. Commit details, including who and where it came from. */}
            <CommitsSection view={view} />

            {/* The diff for the matched files only. Never rendered as an empty
                section: either there is a patch, or the reason it could not be
                read is stated. */}
            <DiffsSection view={view} />

            <BranchesExamined view={view} />

            {/* How a closed cycle was closed, in the same detail the violations
                page gives: the proof Veben recorded for an automatic resolution,
                and who recorded a person's decision. The sentence above already
                says what the closure means, so the proof heading is not repeated. */}
            {view.resolution?.method === "current_state" && view.resolution.automaticProof ? (
              <Section title="Resolution proof" icon={<ShieldCheckIcon className="size-3.5" />}>
                <AutomaticProof resolution={view.resolution} showHeading={false} />
              </Section>
            ) : null}
            {view.resolution?.humanProof?.resolvedBy ? (
              <p className="text-xs text-muted-foreground" data-testid="resolution-recorded-by">
                Recorded by {view.resolution.humanProof.resolvedBy}
              </p>
            ) : null}

            {/* 5. The live cycle, without a second click. */}
            <FoundationLifecycle violationId={view.id} rule={view.rule} projectId={projectId} defaultOpen />

            {actionError ? <StatusBanner tone="error">{actionError}</StatusBanner> : null}

            {view.status === "open" ? (
              dismissOpen ? (
                <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
                  <Label htmlFor="foundation-inspect-dismiss-reason">Reason</Label>
                  <Textarea
                    id="foundation-inspect-dismiss-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why should this detection not be treated as an active breach?"
                    className="min-h-16"
                    maxLength={500}
                    disabled={busy}
                  />
                  <p className="text-xs text-muted-foreground">
                    This is recorded as your decision, not as verification that the repository was
                    checked.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setDismissOpen(false)} disabled={busy}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={dismiss} disabled={busy || tooShort}>
                      {busy ? <Loader2Icon className="animate-spin" /> : <XCircleIcon />}
                      Dismiss violation
                    </Button>
                  </div>
                </div>
              ) : (
                <DialogFooter className="justify-between gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setDismissOpen(true)}>
                    <XCircleIcon />
                    Dismiss as false positive
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                    Close
                  </Button>
                </DialogFooter>
              )
            ) : (
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
              </DialogFooter>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}