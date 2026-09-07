"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { createWorkspaceAction } from "@/lib/actions/workspaces";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/components/shared/status-banner";

interface WorkspaceRef {
  id: string;
  name: string;
}

/** Shared "New workspace" dialog. Keeps the empty-state CTA and the sidebar affordance consistent. */
export function CreateWorkspaceDialog({
  trigger,
  onCreated,
  open,
  onOpenChange,
}: {
  trigger?: React.ReactElement;
  onCreated?: (workspace: WorkspaceRef) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = React.useState(false);
  const controlled = open !== undefined;
  const isOpen = controlled ? open : internalOpen;
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await createWorkspaceAction({ name });
    if (result.ok) {
      setInternalOpen(false);
      onOpenChange?.(false);
      setName("");
      onCreated?.(result.workspace);
      router.push(`/projects?ws=${result.workspace.id}`);
      router.refresh();
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  function handleOpenChange(next: boolean) {
    if (controlled) {
      onOpenChange?.(next);
    } else {
      setInternalOpen(next);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      {!controlled && trigger ? (
        <DialogTrigger render={trigger} />
      ) : !controlled ? (
        <DialogTrigger
          render={
            <Button disabled={busy}>
              <PlusIcon />
              New Workspace
            </Button>
          }
        />
      ) : null}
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