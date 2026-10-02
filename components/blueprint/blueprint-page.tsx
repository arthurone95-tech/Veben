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
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { PageBreadcrumb } from "@/components/shared/page-breadcrumb";
import { ProjectPicker } from "@/components/dashboard/project-picker";
import { usePersistedProject } from "@/components/dashboard/use-persisted-project";
import { FoundationRulesCard } from "@/components/blueprint/foundation-rules-card";
import { RevisionLogCard } from "@/components/blueprint/revision-log-card";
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
}[] = [
  { label: "Bold", icon: BoldIcon, command: "bold" },
  { label: "Italic", icon: ItalicIcon, command: "italic" },
  { label: "H1", icon: Heading1Icon, command: "heading1" },
  { label: "H2", icon: Heading2Icon, command: "heading2" },
  { label: "List", icon: ListIcon, command: "list" },
];

const VIEWS = [
  { id: "visual", label: "Visual", icon: PenLineIcon },
  { id: "preview", label: "Preview", icon: EyeIcon },
] as const;

type ViewMode = (typeof VIEWS)[number]["id"];

const STAGING_KEY = (projectId: string) => `veben:bprevision:${projectId}`;

const DRAFT_KEY = (projectId: string) => `veben:bpdraft:${projectId}`;
const DRAFT_VERSION_NONE = -1;

type EditorDraft = { version: number; content: string };

function readDraft(projectId: string): EditorDraft | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: unknown; content?: unknown };
    if (typeof parsed.version === "number" && typeof parsed.content === "string") {
      return { version: parsed.version, content: parsed.content };
    }
  } catch {
    // A corrupt draft is simply ignored and falls back to the server content.
  }
  return null;
}

function saveDraft(projectId: string, version: number, content: string) {
  try {
    window.sessionStorage.setItem(DRAFT_KEY(projectId), JSON.stringify({ version, content }));
  } catch {
    // Session storage can be unavailable (private mode); editing still works.
  }
}

function clearDraft(projectId: string) {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY(projectId));
  } catch {
    // noop
  }
}

export function BlueprintPage({
  projects,
  projectId,
  blueprint: serverBlueprint,
  revisions: serverRevisions,
  hasWorkspace,
  workspaceId = null,
  expanded = false,
  persistBasePath = "/blueprint",
}: {
  projects: { id: string; name: string }[];
  projectId: string | null;
  blueprint: BlueprintView | null;
  revisions: BlueprintRevision[];
  hasWorkspace: boolean;
  workspaceId?: string | null;
  /** Dedicated /blueprint/editor page: full-height working surface + breadcrumb. */
  expanded?: boolean;
  /** Base path used for project persistence / picker on the current page. */
  persistBasePath?: string;
}) {
  const router = useRouter();
  usePersistedProject({ projects, projectId, basePath: persistBasePath });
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
  const editorRef = React.useRef<MarkdownEditorHandle>(null);
  const previewScrollbar = useAutoHideScrollbar();
  // Guards the staged-suggestion apply against StrictMode's effect double-run:
  // without it the "reset editor" effect below reruns after the staged content
  // is consumed and overwrites the editor back to the current Blueprint
  // (docs/14 §31).
  const stagedKeyRef = React.useRef<string | null>(null);

  const serverVersion = blueprint?.version ?? DRAFT_VERSION_NONE;
  React.useEffect(() => {
    if (projectId && stagedKeyRef.current === STAGING_KEY(projectId)) return;
    // Restore an in-progress draft for this exact Blueprint version when the
    // user moves between the Blueprint page and the dedicated editor page; a
    // draft whose version no longer matches (e.g. after a lock elsewhere) is
    // discarded so stale edits never mask the current True North.
    let initial = blueprint?.content ?? "";
    if (projectId) {
      const draft = readDraft(projectId);
      if (draft && draft.version === serverVersion) initial = draft.content;
      if (draft && draft.version !== serverVersion) clearDraft(projectId);
    }
    setContent(initial);
    setEditing(!blueprint?.isLocked);
    setSyncRequest((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blueprint?.version, blueprint?.isLocked, projectId, serverVersion]);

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
        // Keep an in-progress staged revision safe if the user hops to the
        // dedicated editor page before locking.
        saveDraft(projectId, serverVersion, staged.content);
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
  }, [projectId, serverVersion]);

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
      <div>
        {expanded ? (
          <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
            <PageBreadcrumb
              items={[{ label: "Blueprint", href: "/blueprint" }, { label: "editor" }]}
            />
            <ProjectPicker projects={projects} value={null} basePath={persistBasePath} />
          </div>
        ) : (
          <div className="space-y-6">
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Current Blueprint</h1>
            <ProjectPicker projects={projects} value={null} basePath={persistBasePath} />
          </div>
        )}
        <div className={cn("space-y-6", expanded && "mt-4 md:mt-5")}>
          <EmptyState
            icon={<FileTextIcon className="size-6" />}
            title="Select a project"
            description="Choose a project to view or edit its Blueprint (True North)."
          />
        </div>
      </div>
    );
  }
  const pid = projectId;

  const baseParams = new URLSearchParams();
  if (workspaceId) baseParams.set("ws", workspaceId);
  if (projectId) baseParams.set("project", projectId);
  const editorExpandUrl = `/blueprint/editor?${baseParams.toString()}`;
  const revisionsExpandUrl = `/blueprint/revisions?${baseParams.toString()}`;

  function openEditor() {
    router.push(editorExpandUrl);
  }

  function handleEditorChange(next: string) {
    setContent(next);
    if (projectId) saveDraft(projectId, serverVersion, next);
  }

  async function refreshView() {
    const data = await getBlueprintAction(pid);
    if (data) setView(data);
  }

  function applyToolbar(recipe: (typeof TOOLBAR)[number]) {
    editorRef.current?.format(recipe.command);
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;
    let next = current;
    if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    tabs[next]?.focus();
    setMode(VIEWS[next].id);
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
      clearDraft(pid);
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
    <div className={cn(!expanded && "space-y-6")}>
      {expanded ? (
        <div className="-mx-4 -mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:-mx-6 md:-mt-6 md:px-6 lg:sticky lg:top-14 lg:z-20">
          <div className="flex flex-wrap items-center gap-3">
            <PageBreadcrumb
              items={[
                { label: "Blueprint", href: `/blueprint?${baseParams.toString()}` },
                { label: "editor" },
              ]}
            />
            {blueprint ? (
              <Badge variant={blueprint.isLocked ? "default" : "outline"}>
                v{blueprint.version} · {blueprint.isLocked ? "Locked" : "Draft"}
              </Badge>
            ) : (
              <Badge variant="outline">Not locked</Badge>
            )}
          </div>
          <ProjectPicker projects={projects} value={projectId} basePath={persistBasePath} />
        </div>
      ) : (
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
          <ProjectPicker projects={projects} value={projectId} basePath={persistBasePath} />
        </div>
      )}

      <div className={cn("space-y-6", expanded && "mt-4 md:mt-5")}>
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

      <div className={cn("grid gap-6 lg:items-start", expanded ? "" : "lg:grid-cols-5")}>
        <Card className={expanded ? "" : "lg:col-span-3"}>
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
                  onKeyDown={handleTabKeyDown}
                  className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
                >
                  {VIEWS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      id={`blueprint-tab-${v.id}`}
                      aria-selected={mode === v.id}
                      aria-controls="blueprint-editor-panel"
                      tabIndex={mode === v.id ? 0 : -1}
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
        <CardContent
          className="space-y-3"
          {...(blueprint?.isLocked && !editing
            ? {}
            : {
                role: "tabpanel",
                id: "blueprint-editor-panel",
                "aria-labelledby": `blueprint-tab-${mode}`,
              })}
        >
          {editing && mode === "visual" && (
            <div className="flex flex-wrap gap-1">
              {TOOLBAR.map((t) => (
                <Button
                  key={t.label}
                  variant="ghost"
                  size="sm"
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbar(t)}
                >
                  <t.icon />
                  <span className="sr-only">{t.label}</span>
                </Button>
              ))}
            </div>
          )}

          {editing && mode === "visual" ? (
            <MarkdownEditor
              ref={editorRef}
              value={content}
              onChange={handleEditorChange}
              syncRequest={syncRequest}
              onExpand={expanded ? undefined : openEditor}
              className={expanded ? "h-[calc(100vh-22rem)] min-h-[28rem]" : undefined}
            />
          ) : (
            // Same fixed height + internal scroll as the Visual editor, so a
            // long Blueprint scrolls in place instead of growing the card.
            // Only the Expand button (inside Visual) should ever get bigger.
            <div
              className={cn(
                "markdown-body overflow-y-auto rounded-lg border border-border bg-background/50 px-4 py-3",
                expanded ? "h-[calc(100vh-22rem)] min-h-[28rem]" : "h-72",
                scrollbarThumbClass(previewScrollbar.scrolling),
              )}
              style={scrollbarThumbStyle(previewScrollbar.scrolling)}
              onScroll={previewScrollbar.onScroll}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {content || "_Nothing locked yet._"}
              </ReactMarkdown>
            </div>
          )}
        </CardContent>
      </Card>

      <div className={expanded ? "" : "lg:col-span-2"}>
        <RevisionLogCard
          revisions={revisions}
          projectId={pid}
          expandHref={expanded ? undefined : revisionsExpandUrl}
        />
      </div>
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

      <FoundationRulesCard projectId={pid} workspaceId={workspaceId} />
      </div>
    </div>
  );
}