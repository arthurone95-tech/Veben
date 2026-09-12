"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  FolderPlusIcon,
  PlusIcon,
  ScrollTextIcon,
  ActivityIcon,
  GitBranchIcon,
} from "lucide-react";
import { createProjectAction, updateProjectRepoAction } from "@/lib/actions/projects";
import { CreateWorkspaceDialog } from "@/components/shared/create-workspace-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBanner } from "@/components/shared/status-banner";
import { DeviationBadge } from "@/components/shared/deviation-badge";
import { WorkspaceSwitcherInline } from "@/components/projects/workspace-switcher-inline";

interface ProjectRow {
  id: string;
  name: string;
  repoUrl: string | null;
  blueprintVersion: number | null;
  isLocked: boolean;
  latestScore: number | null;
  latestBand: "on-track" | "minor" | "major" | null;
  latestAt: string | null;
}

export function ProjectsPage({
  workspaces,
  workspaceId,
  projects,
  query,
}: {
  workspaces: { id: string; name: string }[];
  workspaceId: string | null;
  projects: ProjectRow[];
  query: string;
}) {
  const router = useRouter();
  const [filter, setFilter] = React.useState(query);
  // Local mirror so a saved repository URL (or create) updates the visible row
  // immediately without waiting for a server refresh / reload.
  const [rows, setRows] = React.useState<ProjectRow[]>(projects);

  React.useEffect(() => {
    setRows(projects);
  }, [projects]);

  const visible = rows.filter((p) =>
    p.name.toLowerCase().includes(filter.toLowerCase()),
  );

  if (!workspaceId) {
    return (
      <div className="space-y-6">
        <PageHead title="Projects" />
        <EmptyState
          icon={<FolderPlusIcon className="size-6" />}
          title="No workspace yet"
          description="Create a workspace to organize your projects and their Blueprints."
          action={<CreateWorkspaceDialog />}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="shrink-0 font-heading leading-snug text-2xl font-semibold tracking-tight">Projects</h1>
            <WorkspaceSwitcherInline
              workspaces={workspaces}
              value={workspaceId}
              onChange={(id) => {
                router.push(`/projects?ws=${id}`);
                router.refresh();
              }}
            />
          </div>
          {projects.length > 0 ? (
            <div className="flex shrink-0 items-center gap-3">
              <Separator orientation="vertical" className="h-6" />
              <NewProjectDialog
                workspaceId={workspaceId}
                onDone={() => router.refresh()}
              />
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {projects.length === 0 ? (
            <EmptyState
              icon={<FolderPlusIcon className="size-6" />}
              title="No projects yet"
              description="Create a project, then lock its Blueprint to start tracking intent."
              action={
                <NewProjectDialog workspaceId={workspaceId} onDone={() => router.refresh()} triggerVariant />
              }
            />
          ) : (
            <div className="space-y-3">
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter projects…"
                className="max-w-72"
                aria-label="Filter projects"
              />
              <div className="w-full overflow-x-auto">
                <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[20%] min-w-32">Name</TableHead>
                    <TableHead className="hidden w-[26%] min-w-0 lg:table-cell">
                      Repository
                    </TableHead>
                    <TableHead className="w-[18%] min-w-28 whitespace-nowrap text-center">
                      Blueprint
                    </TableHead>
                    <TableHead className="w-[16%] min-w-24 whitespace-nowrap text-center">
                      Drift
                    </TableHead>
                    <TableHead className="w-20 whitespace-nowrap text-center">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">
                        <span className="block max-w-56 truncate">{p.name}</span>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <ProjectRepoDialog
                          projectId={p.id}
                          name={p.name}
                          repoUrl={p.repoUrl}
                          onDone={() => router.refresh()}
                          onSaved={(repoUrl) =>
                            setRows((prev) =>
                              prev.map((r) => (r.id === p.id ? { ...r, repoUrl } : r)),
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-center">
                        {p.blueprintVersion ? (
                          <Badge variant={p.isLocked ? "default" : "outline"}>
                            v{p.blueprintVersion}
                            <span className="ml-1 text-muted-foreground">
                              {p.isLocked ? "locked" : "unlocked"}
                            </span>
                          </Badge>
                        ) : (
                          <span className="text-sm text-muted-foreground">Not locked</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-center">
                        {p.latestScore !== null && p.latestBand ? (
                          <DeviationBadge band={p.latestBand} score={p.latestScore} />
                        ) : (
                          <span className="text-sm text-muted-foreground">No data</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-center gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            className="size-8"
                            title="Open Blueprint"
                            aria-label={`Open Blueprint for ${p.name}`}
                            nativeButton={false}
                            render={<a href={`/blueprint?project=${p.id}&ws=${workspaceId}`} />}
                          >
                            <ScrollTextIcon className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            className="size-8"
                            title="Open Drift"
                            aria-label={`Open Drift for ${p.name}`}
                            nativeButton={false}
                            render={<a href={`/drift?project=${p.id}&ws=${workspaceId}`} />}
                          >
                            <ActivityIcon className="size-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                </Table>
              </div>
              {visible.length === 0 ? (
                <p className="text-sm text-muted-foreground">No projects match “{filter}”.</p>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PageHead({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <h1 className="font-sans text-2xl font-semibold tracking-tight">{title}</h1>
      {action}
    </div>
  );
}

function ProjectNewContent({
  workspaceId,
  onDone,
  triggerVariant,
}: {
  workspaceId: string;
  onDone: () => void;
  triggerVariant?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [repoUrl, setRepoUrl] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const submittingRef = React.useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await createProjectAction({
        workspaceId,
        name,
        repoUrl: repoUrl || undefined,
      });
      if (result.ok) {
        onDone();
        setOpen(false);
        setName("");
        setRepoUrl("");
      } else {
        setError(result.error);
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant={triggerVariant ? "default" : "default"} disabled={busy}>
            <PlusIcon />
            New Project
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Connect a GitHub repository to start measuring intent vs. implementation.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
          <div className="space-y-2">
            <Label htmlFor="p-name">Name</Label>
            <Input
              id="p-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={120}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-repo">Repository URL (optional)</Label>
            <Input
              id="p-repo"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              type="url"
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProjectRepoDialog({
  projectId,
  name,
  repoUrl,
  onDone,
  onSaved,
}: {
  projectId: string;
  name: string;
  repoUrl: string | null;
  onDone: () => void;
  onSaved: (repoUrl: string | null) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState(repoUrl ?? "");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await updateProjectRepoAction({
      projectId,
      repoUrl: value.trim() || undefined,
    });
    if (result.ok) {
      const saved = value.trim() || null;
      setOpen(false);
      onSaved(saved);
      onDone();
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setValue(repoUrl ?? ""); }}>
      <DialogTrigger
        render={
          <Button size="sm" variant="ghost" className="-ml-2 h-7 max-w-full justify-start gap-1.5 px-2" disabled={busy}>
            <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
            {repoUrl ? (
              <span className="max-w-52 truncate font-mono text-xs">{repoUrl}</span>
            ) : (
              <span className="font-mono text-xs text-muted-foreground">Add repository</span>
            )}
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Project repository</DialogTitle>
          <DialogDescription>
            Set the GitHub repository for “{name}”. Sync and Drift use this URL.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
          <div className="space-y-2">
            <Label htmlFor="pr-repo">Repository URL (optional)</Label>
            <Input
              id="pr-repo"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="https://github.com/owner/repo"
              type="url"
            />
            <p className="text-xs text-muted-foreground">Leave empty to remove the repository URL.</p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewProjectDialog({
  workspaceId,
  onDone,
  triggerVariant,
}: {
  workspaceId: string;
  onDone: () => void;
  triggerVariant?: boolean;
}) {
  return <ProjectNewContent workspaceId={workspaceId} onDone={onDone} triggerVariant={triggerVariant} />;
}