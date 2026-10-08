"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { suggestRevisionAction } from "@/lib/actions/revisions";
import type { RevisionSuggestion } from "@/lib/ai/revisions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBanner } from "@/components/shared/status-banner";
import { projectHref } from "@/lib/utils/project-paths";

const STAGING_PREFIX = "veben:bprevision:";

// Scrollable dialog body with a slim scrollbar that follows the theme (border
// token) instead of the browser's default, so it matches light and dark mode.
const THEMED_SCROLL_AREA =
  "flex-1 overflow-y-auto px-6 py-4 " +
  "[&::-webkit-scrollbar]:w-1.5 " +
  "[&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:rounded-full " +
  "[&::-webkit-scrollbar-thumb]:bg-border " +
  "[&::-webkit-scrollbar-thumb]:hover:bg-border/70";

/**
 * On-demand NVIDIA revision suggestions (docs/16 §3). Generates a proposal,
 * shows it for human review, and on "Review in Blueprint" stages it in
 * sessionStorage for the Blueprint editor to prefill as an editable draft.
 * Never modifies or locks the Blueprint.
 */
export function SuggestRevision({
  projectId,
  className,
}: {
  projectId: string;
  /** Layout classes for the trigger button; it no longer forces full width. */
  className?: string;
}) {
  const router = useRouter();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const [generating, setGenerating] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [suggestion, setSuggestion] = React.useState<RevisionSuggestion | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);

  async function handleSuggest() {
    setGenerating(true);
    setUnavailable(false);
    setSuggestion(null);
    const result = await suggestRevisionAction({ projectId });
    if (result.ok) {
      setSuggestion(result.suggestion);
    } else {
      setUnavailable(true);
    }
    setGenerating(false);
    setOpen(true);
  }

  function handleApply() {
    if (!suggestion) return;
    try {
      window.sessionStorage.setItem(
        `${STAGING_PREFIX}${projectId}`,
        JSON.stringify(suggestion),
      );
    } catch {
      // Storage unavailable (private mode etc.): the proposal simply cannot be
      // staged, so the user is not taken anywhere misleading.
      setUnavailable(true);
      return;
    }
    router.push(projectHref(projectId, "blueprint"));
  }

  return (
    <>
      <Button
        ref={triggerRef}
        variant="secondary"
        className={className}
        onClick={handleSuggest}
        disabled={generating}
      >
        {generating ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
        {generating ? "Generating…" : "Suggest revision"}
      </Button>

      <Dialog open={open} onOpenChange={(o) => !o && !generating && setOpen(false)}>
        <DialogContent
          finalFocus={triggerRef}
          className="flex max-h-[85vh] max-w-2xl flex-col gap-0 p-0 sm:max-w-2xl"
        >
          <DialogHeader className="px-6 pb-2 pt-6">
            <DialogTitle>Suggested revision</DialogTitle>
            <DialogDescription>
              Generated from the current Blueprint and recent commits. Review and edit it in
              the Blueprint editor before deciding to lock it.
            </DialogDescription>
          </DialogHeader>

          <div
            className={THEMED_SCROLL_AREA}
            style={{ scrollbarColor: "hsl(var(--border)) transparent", scrollbarWidth: "thin" }}
          >
            {unavailable ? (
              <StatusBanner tone="error">Revision suggestions are unavailable right now.</StatusBanner>
            ) : suggestion ? (
              <div className="space-y-4">
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">Suggested revised Blueprint</h3>
                  <div className="markdown-body whitespace-pre-wrap break-words rounded-lg border border-border bg-background/50 px-4 py-3">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                      {suggestion.content}
                    </ReactMarkdown>
                  </div>
                </section>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">Proposed reason</h3>
                  <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-background/50 px-4 py-3 text-sm leading-relaxed text-foreground/90">
                    {suggestion.reason}
                  </p>
                </section>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Preparing…</p>
            )}
          </div>

          <DialogFooter className="border-t border-border px-6 py-4">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleApply} disabled={!suggestion}>
              <SparklesIcon />
              Review in Blueprint
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}