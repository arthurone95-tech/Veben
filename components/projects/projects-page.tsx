"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  FolderPlusIcon,
  PlusIcon,
  ScrollTextIcon,
  ActivityIcon,
} from "lucide-react";
import { createWorkspaceAction } from "@/lib/actions/workspaces";
import { createProjectAction } from "@/lib/actions/projects";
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
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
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

  const visible = projects.filter((p) =>
    p.name.toLowerCase().includes(filter.toLowerCase()),
  );

  if (!workspaceId) {
    return (
      <div className="space-y-6">
        <PageHead title="Projects" action={<NewWorkspaceDialog />} />
        <EmptyState
          icon={<FolderPlusIcon className="size-6" />}
          title="No workspace yet"
          description="Create a workspace to organize your projects and their Blueprints."
          action={<NewWorkspaceDialog triggerVariant />}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-2xl font-semibold tracking-tight">Projects</CardTitle>
          <div className="flex items-center gap-2">
            <WorkspaceSwitcherInline
              workspaces={workspaces}
              value={workspaceId}
              onChange={(id) => {
                router.push(`/projects?ws=${id}`);
                router.refresh();
              }}
            />
            <NewProjectDialog
              workspaceId={workspaceId}
              onDone={() => router.refresh()}
            />
          </div>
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
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden md:table-cell">Repository</TableHead>
                    <TableHead>Blueprint</TableHead>
                    <TableHead>Drift</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell className="hidden max-w-56 truncate font-mono text-xs text-muted-foreground md:table-cell">
                        {p.repoUrl ?? "—"}
                      </TableCell>
                      <TableCell>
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
                      <TableCell>
                        {p.latestScore !== null && p.latestBand ? (
                          <DeviationBadge band={p.latestBand} score={p.latestScore} />
                        ) : (
                          <span className="text-sm text-muted-foreground">No data</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" render={<a href={`/blueprint?project=${p.id}`} />}>
                            <ScrollTextIcon />
                            Blueprint
                          </Button>
                          <Button size="sm" variant="ghost" render={<a href={`/drift?project=${p.id}`} />}>
                            <ActivityIcon />
                            Drift
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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

function WorkspaceNewContent({ triggerVariant }: { triggerVariant?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await createWorkspaceAction({ name });
    if (result.ok) {
      setOpen(false);
      setName("");
      router.push(`/projects?ws=${result.workspace.id}`);
      router.refresh();
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant={triggerVariant ? "default" : "outline"} disabled={busy}>
            <PlusIcon />
            New Workspace
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription>Workspaces group projects that share connections.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
          <div className="space-y-2">
            <Label htmlFor="ws-name">Name</Label>
            <Input
              id="ws-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              Create workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewWorkspaceDialog({ triggerVariant }: { triggerVariant?: boolean }) {
  return <WorkspaceNewContent triggerVariant={triggerVariant} />;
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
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
    setBusy(false);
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