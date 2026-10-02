"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, ShieldAlertIcon } from "lucide-react";
import {
  resolveFoundationViolationAction,
  type FoundationViolationResolutionKind,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBanner } from "@/components/shared/status-banner";

/**
 * The reason floor the form enforces before submitting.
 *
 * The server is the authority - `normalizeResolutionReason` refuses a shorter
 * reason and returns the exact message - so this is a convenience that spares a
 * round trip, never the rule. It is declared here rather than imported from
 * `lib/engine/foundation-human-resolution.ts` because that module imports the
 * database and must not reach a client bundle. `tests/unit/foundation-resolution-dialog.test.tsx`
 * asserts this value against the engine's exported constant so the two cannot
 * drift apart unnoticed.
 */
export const MIN_REASON_LENGTH = 10;

const COPY = {
  resolved: {
    title: "Resolve this violation",
    description:
      "Records that the breach was real and has been addressed. Veben will not re-verify the repository, so this stays a person's decision.",
    submit: "Resolve violation",
    pending: "Resolving...",
  },
  dismissed: {
    title: "Dismiss as a false positive",
    description:
      "Records that the detection was wrong and this violation does not apply. The detection itself is kept; only this cycle is closed.",
    submit: "Dismiss violation",
    pending: "Dismissing...",
  },
} as const;

/**
 * Turn a server result into something a person can act on.
 *
 * The server's messages are written for this purpose and are used verbatim for
 * the cases it can explain, so the form never states a reason the action did
 * not. `conflict` is deliberately not retryable in the UI: the cycle was closed
 * by something else, and re-submitting would be re-deciding a closed cycle.
 */
function describeFailure(code: string, error: string): string {
  if (code === "conflict") return error;
  if (code === "unauthorized" || code === "not_found") return "Veben did not find that violation in the selected project.";
  if (code === "invalid") return error;
  return "Could not record that decision right now.";
}

/**
 * The Step 13 human decision form.
 *
 * One dialog for both decisions, differing only in wording and in the `kind`
 * sent to `resolveFoundationViolationAction`. There is no second resolution
 * mechanism here: the dialog cannot write a status, a method or a proof, it
 * supplies a reason and one of the two recorded intents, and the action decides
 * everything else.
 *
 * Every path through it states that no repository state was examined, because
 * the row it closes will carry `resolved_by = user:<id>` and no verification
 * columns, and a reader of that row later must not infer a machine check that
 * never happened.
 */
export function FoundationResolutionDialog({
  violationId,
  rule,
  projectId,
  kind,
  open,
  onOpenChange,
}: {
  violationId: string;
  rule: string;
  /** Used only to detect that a project switch happened under an open dialog. */
  projectId: string;
  kind: FoundationViolationResolutionKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const copy = COPY[kind];
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // The project this dialog was opened against. A submit after a switch would
  // send the previous project's violation id to the action.
  const openedFor = React.useRef(projectId);
  const currentProjectId = React.useRef(projectId);
  currentProjectId.current = projectId;

  const trimmed = reason.trim();
  const tooShort = trimmed.length < MIN_REASON_LENGTH;
  const remaining = Math.max(0, MIN_REASON_LENGTH - trimmed.length);

  // Reopening for a different cycle must not carry the previous reason or a
  // previous failure across.
  React.useEffect(() => {
    if (open) {
      openedFor.current = projectId;
      setReason("");
      setError(null);
    }
  }, [open, projectId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || tooShort) return;
    if (openedFor.current !== currentProjectId.current) {
      setError("The project changed while this dialog was open. Reopen the violation to record a decision.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await resolveFoundationViolationAction(violationId, trimmed, kind);
      if (openedFor.current !== currentProjectId.current) return;
      if (result.ok) {
        onOpenChange(false);
        setReason("");
        router.refresh();
        return;
      }
      setError(describeFailure(result.code, result.error));
    } catch {
      if (openedFor.current !== currentProjectId.current) return;
      setError("Could not record that decision right now.");
    }
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlertIcon className="size-4 text-destructive" />
            {copy.title}
          </DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

          <div className="rounded border border-border bg-muted/40 px-3 py-2">
            <p className="text-xs font-medium text-muted-foreground">Foundation rule</p>
            <p className="mt-0.5 text-sm break-words">{rule}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="foundation-resolution-reason">Reason</Label>
            <Textarea
              id="foundation-resolution-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              maxLength={500}
              rows={3}
              disabled={busy}
              aria-describedby="foundation-resolution-reason-hint"
              placeholder="Why is this violation closed?"
            />
            <p id="foundation-resolution-reason-hint" className="text-xs text-muted-foreground">
              {tooShort
                ? `A reason is required. ${remaining} more ${remaining === 1 ? "character" : "characters"}.`
                : "Recorded on the cycle so the decision can be audited later."}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={kind === "dismissed" ? "ghost" : "default"}
              disabled={busy || tooShort}
            >
              {busy ? <Loader2Icon className="animate-spin" /> : null}
              {busy ? copy.pending : copy.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
