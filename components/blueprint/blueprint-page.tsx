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
} from "lucide-react";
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

const TOOLBAR = [
  { label: "Bold", icon: BoldIcon, wrap: (s: string) => `**${s}**`, block: false },
  { label: "Italic", icon: ItalicIcon, wrap: (s: string) => `_${s}_`, block: false },
  { label: "H1", icon: Heading1Icon, wrap: (s: string) => `\n# ${s}\n`, block: true },
  { label: "H2", icon: Heading2Icon, wrap: (s: string) => `\n## ${s}\n`, block: true },
  { label: "List", icon: ListIcon, wrap: (s: string) => `\n- ${s}\n`, block: true },
];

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
  const [mode, setMode] = React.useState<"preview" | "raw">("preview");
  const [editing, setEditing] = React.useState(!blueprint?.isLocked);
  const [revisionOpen, setRevisionOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [banner, setBanner] = React.useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [diffOpen, setDiffOpen] = React.useState<BlueprintRevision | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    setContent(blueprint?.content ?? "");
    setEditing(!blueprint?.isLocked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blueprint?.version, blueprint?.isLocked]);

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

  function applyToolbar(recipe: (typeof TOOLBAR)[number]) {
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

      {!blueprint && (
        <StatusBanner tone="info">
          This project has no True North yet. Write your intent below and lock it.
        </StatusBanner>
      )}

      <Card>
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
                <Button variant="ghost" onClick={() => setMode(mode === "preview" ? "raw" : "preview")}>
                  {mode === "preview" ? "Raw" : "Preview"}
                </Button>
                <Button onClick={onLockClick} disabled={busy || !changed}>
                  <LockIcon />
                  {busy ? "Locks…" : "Lock Blueprint"}
                </Button>
              </>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {(!blueprint?.isLocked || editing) && (
            <div className="flex flex-wrap gap-1">
              {TOOLBAR.map((t) => (
                <Button key={t.label} variant="ghost" size="sm" onClick={() => applyToolbar(t)} type="button">
                  <t.icon />
                  <span className="sr-only">{t.label}</span>
                </Button>
              ))}
            </div>
          )}

          {editing || (!blueprint?.isLocked && mode === "raw") ? (
            <Textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write the True North as plain text or Markdown…"
              className="min-h-72 font-mono text-sm"
            />
          ) : (
            <div className="markdown-body rounded-lg border border-border bg-background/50 px-4 py-3">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {content || "_Nothing locked yet._"}
              </ReactMarkdown>
            </div>
          )}
        </CardContent>
      </Card>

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
              <Button onClick={handleLock} disabled={busy || !reason.trim()}>
                {busy ? <Loader2Icon className="animate-spin" /> : <LockIcon />}
                Archive & Set New True North
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-medium">Revision Log</CardTitle>
          <CardDescription>Immutable record of every change to the True North.</CardDescription>
        </CardHeader>
        <CardContent>
          {revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No revisions yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reason</TableHead>
                  <TableHead>Changed</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {revisions.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-md">{r.reason}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(r.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => setDiffOpen(r)}>
                        View diff
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <FoundationRulesCard projectId={pid} />

      <Dialog open={diffOpen !== null} onOpenChange={(o) => !o && setDiffOpen(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Revision diff</DialogTitle>
            <DialogDescription>{diffOpen?.reason}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">Previous</p>
              <div className="max-h-64 overflow-auto rounded-lg border border-border bg-background/50 px-3 py-2 font-mono text-xs">
                {diffOpen?.previousContent || "—"}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">New</p>
              <div className="max-h-64 overflow-auto rounded-lg border border-border bg-on-track/10 px-3 py-2 font-mono text-xs">
                {diffOpen?.newContent || "—"}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setDiffOpen(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}