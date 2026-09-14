"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import {
  BoldIcon,
  ItalicIcon,
  Heading1Icon,
  Heading2Icon,
  ListIcon,
  Loader2Icon,
  LockIcon,
  UnlockIcon,
  FileTextIcon,
  EyeIcon,
  PenLineIcon,
  Maximize2Icon,
} from "lucide-react";
import { cn } from "cn";
import {
  getBlueprintAction,
  lockBlueprintAction,
  unlockBlueprintAction,
  type BlueprintRevision,
  type BlueprintView,
} from "@/lib/actions/blueprint";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { FoundationRulesCard } from "@/components/blueprint/foundation-rules-card";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type RichTextCommand,
} from "@/components/blueprint/markdown-editor";
import {
  useAutoHideScrollbar,
  scrollbarThumbClass,
  scrollbarThumbStyle,
} from "@/hooks/use-auto-hide-scrollbar";

const TOOLBAR: {
  label: string;
  icon: typeof BoldIcon;
  command: RichTextCommand;
  wrap: (s: string) => string;
  block: boolean;
}[] = [
  { label: "Bold", icon: BoldIcon, command: "bold", wrap: (s: string) => `**${s}**`, block: false },
  { label: "Italic", icon: ItalicIcon, command: "italic", wrap: (s: string) => `_${s}_`, block: false },
  { label: "H1", icon: Heading1Icon, command: "heading1", wrap: (s: string) => `\n# ${s}\n`, block: true },
  { label: "H2", icon: Heading2Icon, command: "heading2", wrap: (s: string) => `\n## ${s}\n`, block: true },
  { label: "List", icon: ListIcon, command: "list", wrap: (s: string) => `\n- ${s}\n`, block: true },
];

const VIEWS = [
  { id: "visual", label: "Visual", icon: PenLineIcon },
  { id: "raw", label: "Raw", icon: FileTextIcon },
  { id: "preview", label: "Preview", icon: EyeIcon },
] as const;

type ViewMode = (typeof VIEWS)[number]["id"];

const STAGING_KEY = (projectId: string) => `veben:bprevision:${projectId}`;

export function BlueprintPage({
  projects,
  projectId,
  blueprint: serverBlueprint,
  revisions: serverRevisions,
  hasWorkspace,
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  blueprint: BlueprintView | null;
  revisions: BlueprintRevision[];
  hasWorkspace: boolean;
}) {
  const router = useRouter();
  usePersistedProject({ projects, projectId, basePath: "/blueprint" });
  // Server data is mirrored into local state so mutations reflect immediately
  // instead of waiting on a router refresh / remount (fixes stale header,
  // badge, editor mode and Revision Log after lock / unlock / revision).
  const [view, setView] = React.useState({ blueprint: serverBlueprint, revisions: serverRevisions });
  React.useEffect(() => {
    setView({ blueprint: serverBlueprint, revisions: serverRevisions });
  }, [serverBlueprint, serverRevisions]);
  const blueprint = view.blueprint;
  const revisions = view.revisions;
  const [content, setContent] = React.useState(blueprint?.content ?? "");
  const [mode, setMode] = React.useState<ViewMode>("visual");
  const [editing, setEditing] = React.useState(!blueprint?.isLocked);
  const [revisionOpen, setRevisionOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [banner, setBanner] = React.useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [suggested, setSuggested] = React.useState<{ content: string; reason: string } | null>(null);
  // Bumped whenever an external value must re-sync the WYSIWYG editor's DOM
  // (e.g. a staged revision). Editing never triggers it: re-rendering the
  // editor host mid-session drops Chrome's native redo entry (docs/14 §31).
  const [syncRequest, setSyncRequest] = React.useState(0);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const editorRef = React.useRef<MarkdownEditorHandle>(null);
  const [rawExpanded, setRawExpanded] = React.useState(false);
  const rawScrollbar = useAutoHideScrollbar();
  const rawExpandedScrollbar = useAutoHideScrollbar();
  // Guards the staged-suggestion apply against StrictMode's effect double-run:
  // without it the "reset editor" effect below reruns after the staged content
  // is consumed and overwrites the editor back to the current Blueprint
  // (docs/14 §31).
  const stagedKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (projectId && stagedKeyRef.current === STAGING_KEY(projectId)) return;
    setContent(blueprint?.content ?? "");
    setEditing(!blueprint?.isLocked);
    setSyncRequest((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blueprint?.version, blueprint?.isLocked, projectId]);

  // Apply a staged revision suggestion (docs/16 §3.4) exactly once. The stage
  // is read-once: it is removed here so a later visit never reapplies it.
  React.useEffect(() => {
    if (!projectId) return;
    try {
      const key = STAGING_KEY(projectId);
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      const staged = JSON.parse(raw) as { content?: unknown; reason?: unknown };
      if (typeof staged?.content === "string" && staged.content.trim()) {
        const reason = typeof staged.reason === "string" ? staged.reason : "";
        window.sessionStorage.removeItem(key);
        stagedKeyRef.current = key;
        setContent(staged.content);
        setReason(reason);
        setEditing(true);
        setSuggested({ content: staged.content, reason });
        setSyncRequest((n) => n + 1);
        // The ref only needs to survive the StrictMode double-invoke that
        // runs synchronously in the same commit; clear it right after that
        // window so later reset behavior (lock/unlock/project switch) is
        // unaffected.
        queueMicrotask(() => {
          if (stagedKeyRef.current === key) stagedKeyRef.current = null;
        });
      }
    } catch {
      // Malformed or unreadable staged data is simply ignored.
    }
  }, [projectId]);

  if (!hasWorkspace) {
    return (
      <EmptyState
        icon={<FileTextIcon className="size-6" />}
        title="No workspace yet"
        description="Create a workspace and a project before locking a Blueprint."
      />
    );
  }
  if (!projectId) {
    return (
      <div className="space-y-6">
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Current Blueprint</h1>
        <ProjectPicker projects={projects} value={null} basePath="/blueprint" />
        <EmptyState
          icon={<FileTextIcon className="size-6" />}
          title="Select a project"
          description="Choose a project to view or edit its Blueprint (True North)."
        />
      </div>
    );
  }
  const pid = projectId;

  async function refreshView() {
    const data = await getBlueprintAction(pid);
    if (data) setView(data);
  }

  // Revision diffs open on a dedicated page (hero + two independently
  // scrollable columns) so long Blueprints are readable end to end.
  function openDiff(revisionId: string) {
    router.push(
      `/blueprint/diff?project=${encodeURIComponent(pid)}&revision=${encodeURIComponent(revisionId)}`,
    );
  }

  function applyToolbar(recipe: (typeof TOOLBAR)[number]) {
    if (mode === "visual") {
      editorRef.current?.format(recipe.command);
      return;
    }
    const el = textareaRef.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || "text";
    const wrapped = recipe.wrap(selected);
    const next = content.slice(0, start) + wrapped + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, start + wrapped.length);
    });
  }

  async function handleLock() {
    setBusy(true);
    setBanner(null);
    const result = await lockBlueprintAction({ projectId: pid, content, reason: reason || undefined });
    if (result.ok) {
      setBanner({ tone: "success", text: `Blueprint locked as version ${result.version}.` });
      setRevisionOpen(false);
      setReason("");
      setSuggested(null);
      await refreshView();
      router.refresh();
    } else {
      if (result.code === "reason_required") {
        setRevisionOpen(true);
      } else {
        setBanner({ tone: "error", text: result.error });
      }
    }
    setBusy(false);
  }

  function onLockClick() {
    if (blueprint && !blueprint.isLocked && content !== blueprint.content) {
      // Locking a changed draft implies a revision (server requires a reason).
      setRevisionOpen(true);
    } else {
      handleLock();
    }
  }

  async function handleUnlock() {
    setBusy(true);
    const result = await unlockBlueprintAction(pid);
    if (result.ok) {
      setEditing(true);
      setBanner({ tone: "success", text: "Blueprint unlocked for editing." });
      await refreshView();
      router.refresh();
    } else {
      setBanner({ tone: "error", text: result.error });
    }
    setBusy(false);
  }

  const changed = blueprint ? content.trim() !== blueprint.content.trim() && content.trim().length > 0 : content.trim().length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Current Blueprint</h1>
          {blueprint ? (
            <Badge variant={blueprint.isLocked ? "default" : "outline"}>
              v{blueprint.version} · {blueprint.isLocked ? "Locked" : "Draft"}
            </Badge>
          ) : (
            <Badge variant="outline">Not locked</Badge>
          )}
        </div>
        <ProjectPicker projects={projects} value={projectId} basePath="/blueprint" />
      </div>

      {banner ? <StatusBanner tone={banner.tone}>{banner.text}</StatusBanner> : null}

      {suggested ? (
        <StatusBanner tone="info">
          Suggested revision loaded — review, then Lock Blueprint to apply.
        </StatusBanner>
      ) : null}

      {!blueprint && (
        <StatusBanner tone="info">
          This project has no True North yet. Write your intent below and lock it.
        </StatusBanner>
      )}

      <div className="grid gap-6 lg:grid-cols-5 lg:items-start">
        <Card className="lg:col-span-3">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="text-lg font-medium">
              {blueprint && blueprint.isLocked && !editing ? "Locked Blueprint" : "Blueprint editor"}
            </CardTitle>
            <CardDescription>
              Locked entries are immutable. Changing one creates a Revision.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {blueprint?.isLocked && !editing ? (
              <Button variant="outline" onClick={handleUnlock} disabled={busy}>
                <UnlockIcon />
                Edit
              </Button>
            ) : (
              <>
                <div
                  role="tablist"
                  aria-label="Editor view"
                  className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
                >
                  {VIEWS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      aria-selected={mode === v.id}
                      onClick={() => setMode(v.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        mode === v.id
                          ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <v.icon className="size-3.5" />
                      {v.label}
                    </button>
                  ))}
                </div>
                <Button onClick={onLockClick} disabled={busy || !changed}>
                  <LockIcon />
                  {busy ? "Locks…" : "Lock Blueprint"}
                </Button>
              </>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {(!blueprint?.isLocked || editing) && mode !== "preview" && (
            <div className="flex flex-wrap gap-1">
              {TOOLBAR.map((t) => (
                <Button
                  key={t.label}
                  variant="ghost"
                  size="sm"
                  type="button"
                  onMouseDown={mode === "visual" ? (e) => e.preventDefault() : undefined}
                  onClick={() => applyToolbar(t)}
                >
                  <t.icon />
                  <span className="sr-only">{t.label}</span>
                </Button>
              ))}
            </div>
          )}

          {editing || (!blueprint?.isLocked && mode === "raw") ? (
            mode === "visual" ? (
              <MarkdownEditor
                ref={editorRef}
                value={content}
                onChange={setContent}
                syncRequest={syncRequest}
              />
            ) : mode === "raw" ? (
              <div className="relative">
                <Textarea
                  ref={textareaRef}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  onScroll={rawScrollbar.onScroll}
                  placeholder="Write the True North as plain text or Markdown…"
                  className={cn(
                    "h-72 resize-none pr-8 font-mono text-sm",
                    scrollbarThumbClass(rawScrollbar.scrolling),
                  )}
                  style={scrollbarThumbStyle(rawScrollbar.scrolling)}
                />
                <button
                  type="button"
                  onClick={() => setRawExpanded(true)}
                  title="Expand editor"
                  aria-label="Expand editor"
                  className="absolute bottom-2 right-2 inline-flex size-6 items-center justify-center rounded-md border border-border bg-background/80 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:bg-background hover:text-foreground"
                >
                  <Maximize2Icon className="size-3.5" />
                </button>
              </div>
            ) : (
              <div className="markdown-body rounded-lg border border-border bg-background/50 px-4 py-3">
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                  {content || "_Nothing locked yet._"}
                </ReactMarkdown>
              </div>
            )
          ) : (
            <div className="markdown-body rounded-lg border border-border bg-background/50 px-4 py-3">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {content || "_Nothing locked yet._"}
              </ReactMarkdown>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-lg font-medium">Revision Log</CardTitle>
          <CardDescription>
            Immutable record of every change to the True North.
            {revisions.length > 0 ? ` ${revisions.length} total.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No revisions yet.</p>
          ) : (
            <div
              className={
                "max-h-[26rem] overflow-y-auto rounded-md " +
                "[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent " +
                "[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border"
              }
              style={{ scrollbarColor: "hsl(var(--border)) transparent", scrollbarWidth: "thin" }}
            >
              <Table className="table-fixed">
                <TableHeader className="sticky top-0 z-10 bg-card">
                  <TableRow>
                    <TableHead className="w-[55%]">Reason</TableHead>
                    <TableHead className="w-[25%]">Changed</TableHead>
                    <TableHead className="w-[20%] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {revisions.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="max-w-0">
                        {/* Long reasons are kept to one line and truncated instead of
                            forcing a horizontal scrollbar; click it (or "View diff")
                            to read the full reason on the dedicated diff page. */}
                        <button
                          type="button"
                          onClick={() => openDiff(r.id)}
                          title={r.reason}
                          className="block w-full truncate text-left underline-offset-2 hover:text-foreground hover:underline"
                        >
                          {r.reason}
                        </button>
                      </TableCell>
                      <TableCell className="truncate text-muted-foreground">
                        {new Date(r.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="ghost" onClick={() => openDiff(r.id)}>
                          View diff
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      </div>

      {revisionOpen && (
        <Dialog open={revisionOpen} onOpenChange={setRevisionOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Revision</DialogTitle>
              <DialogDescription>
                Changes to a locked Blueprint archive the current True North and record why the
                intent changed.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="rev-reason">Reason for the revision</Label>
              <Textarea
                id="rev-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. The product pivot to focus on semantic layers; feature X is deprecated."
                maxLength={1000}
                className="min-h-24"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRevisionOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleLock} disabled={busy || !reason.trim()}>
                {busy ? <Loader2Icon className="animate-spin" /> : <LockIcon />}
                Archive & Set New True North
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={rawExpanded} onOpenChange={setRawExpanded}>
        <DialogContent className="flex h-[85vh] max-w-3xl flex-col gap-3">
          <DialogHeader>
            <DialogTitle>Blueprint editor</DialogTitle>
            <DialogDescription>
              A larger view for reading, writing, or pasting a long Blueprint. Closing returns you to
              the page — nothing extra to save, it&apos;s the same editor.
            </DialogDescription>
          </DialogHeader>
          {rawExpanded && (
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onScroll={rawExpandedScrollbar.onScroll}
              placeholder="Write the True North as plain text or Markdown…"
              className={cn(
                "flex-1 resize-none font-mono text-sm",
                scrollbarThumbClass(rawExpandedScrollbar.scrolling),
              )}
              style={scrollbarThumbStyle(rawExpandedScrollbar.scrolling)}
              autoFocus
            />
          )}
          <DialogFooter>
            <Button onClick={() => setRawExpanded(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FoundationRulesCard projectId={pid} />
    </div>
  );
}