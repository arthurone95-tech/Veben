"use client";

import * as React from "react";
import { Loader2Icon, PencilIcon, SaveIcon, XIcon } from "lucide-react";
import { renameWorkspaceAction } from "@/lib/actions/workspaces";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/components/shared/status-banner";

export type WorkspaceInfo = {
  id: string;
  name: string;
  createdAt: string;
  ownerEmail: string;
};

function formatCreatedDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

export function WorkspaceCard({ workspace }: { workspace: WorkspaceInfo }) {
  const [editing, setEditing] = React.useState(false);
  const [name, setName] = React.useState(workspace.name);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const result = await renameWorkspaceAction({ workspaceId: workspace.id, name });
      if (result.ok) {
        setEditing(false);
        setSuccess("Workspace renamed.");
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    setName(workspace.name);
    setError(null);
    setSuccess(null);
    setEditing(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Workspace</CardTitle>
        <CardDescription>Information about the workspace you are currently using.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {success ? <StatusBanner tone="success">{success}</StatusBanner> : null}
        {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Current workspace</span>
            <span>{workspace.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Workspace ID</span>
            <span className="font-mono text-xs">{workspace.id}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Created</span>
            <span>{formatCreatedDate(workspace.createdAt)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Owner</span>
            <span>{workspace.ownerEmail}</span>
          </div>
        </div>
        {editing ? (
          <form onSubmit={handleSave} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="workspace-name">Workspace name</Label>
              <Input
                id="workspace-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
                Save changes
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleCancel} disabled={busy}>
                <XIcon />
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </CardContent>
      {!editing ? (
        <CardFooter>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <PencilIcon />
            Edit workspace
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}