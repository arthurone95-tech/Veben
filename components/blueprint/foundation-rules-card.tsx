"use client";

import * as React from "react";
import { PlusIcon, Loader2Icon, ShieldAlertIcon, Trash2Icon } from "lucide-react";
import {
  addFoundationRuleAction,
  deleteFoundationRuleAction,
  getFoundationRulesAction,
  toggleFoundationRuleAction,
  type FoundationRulesView,
} from "@/lib/actions/foundation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

/** Blueprint: maintain the non-negotiable Foundation rules (docs/16 §2). */
export function FoundationRulesCard({
  projectId,
  workspaceId = null,
}: {
  projectId: string;
  /** Carried into the Drift link so it cannot fall back to another workspace. */
  workspaceId?: string | null;
}) {
  const [data, setData] = React.useState<FoundationRulesView | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [input, setInput] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [busyRuleId, setBusyRuleId] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<FoundationRulesView["rules"][number] | null>(null);

  async function load() {
    try {
      setError(null);
      setData(await getFoundationRulesAction(projectId));
    } catch {
      setData({ rules: [], openViolations: 0 });
      setError("Foundation rules are unavailable right now.");
    }
  }

  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    const rule = input.trim();
    if (!rule || adding) return;
    setAdding(true);
    setError(null);
    try {
      const result = await addFoundationRuleAction(projectId, rule);
      if (result.ok) {
        setInput("");
        await load();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Could not add the rule right now.");
    }
    setAdding(false);
  }

  async function handleToggle(ruleId: string, isActive: boolean) {
    setBusyRuleId(ruleId);
    setError(null);
    try {
      const result = await toggleFoundationRuleAction(ruleId, !isActive);
      if (result.ok) await load();
      else setError(result.error);
    } catch {
      setError("Could not update the rule right now.");
    }
    setBusyRuleId(null);
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setBusyRuleId(confirmDelete.id);
    setError(null);
    try {
      const result = await deleteFoundationRuleAction(confirmDelete.id);
      if (result.ok) await load();
      else setError(result.error);
    } catch {
      setError("Could not delete the rule right now.");
    }
    setBusyRuleId(null);
    setConfirmDelete(null);
  }

  const rules = data?.rules ?? [];
  const openViolations = data?.openViolations ?? 0;

  // Carries `ws` as well as `project`. With only the project id, the Drift route
  // resolves the workspace from the persisted cookie and can land on a
  // different workspace's project.
  const driftHref = (() => {
    const params = new URLSearchParams();
    if (workspaceId) params.set("ws", workspaceId);
    if (projectId) params.set("project", projectId);
    return `/drift?${params.toString()}`;
  })();

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg font-medium">
            <ShieldAlertIcon className="size-4 text-muted-foreground" />
            Foundation rules
          </CardTitle>
          <CardDescription>
            Non-negotiable constraints. Violations alert immediately, independent of the deviation score.
          </CardDescription>
        </div>
        {openViolations > 0 ? (
          <Button
            variant="destructive"
            size="sm"
            nativeButton={false}
            render={<a href={driftHref} />}
          >
            {openViolations} open alert{openViolations === 1 ? "" : "s"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={handleAdd} className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='e.g. "never commit api keys"'
            aria-label="New Foundation rule"
            maxLength={200}
            disabled={adding}
          />
          <Button type="submit" disabled={adding || input.trim().length < 3}>
            {adding ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
            Add rule
          </Button>
        </form>

        {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

        {!data ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rules.length === 0 ? (
          <EmptyState
            icon={<ShieldAlertIcon className="size-5" />}
            title="No Foundation rules yet"
            description="Add rules the implementation must never breach, like avoiding risky operations or hardcoded credentials."
          />
        ) : (
          <ul className="divide-y divide-border">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center gap-3 py-2.5">
                <span
                  className={`size-2 shrink-0 rounded-full ${rule.isActive ? "bg-on-track" : "bg-muted-foreground"}`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-sm">{rule.rule}</span>
                <Badge variant={rule.isActive ? "outline" : "secondary"} className="cursor-default">
                  {rule.isActive ? "Active" : "Paused"}
                </Badge>
                <Switch
                  checked={rule.isActive}
                  onCheckedChange={() => handleToggle(rule.id, rule.isActive)}
                  disabled={busyRuleId === rule.id}
                  aria-label={`${rule.isActive ? "Pause" : "Activate"} rule ${rule.rule}`}
                  title={`${rule.isActive ? "Pause" : "Activate"} rule`}
                  className="pointer-events-auto"
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Delete rule ${rule.rule}`}
                  onClick={() => setConfirmDelete(rule)}
                  disabled={busyRuleId === rule.id}
                >
                  <Trash2Icon className="text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={confirmDelete !== null} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Foundation rule?</DialogTitle>
            <DialogDescription>
              “{confirmDelete?.rule}” will stop being enforced. Its open alerts are marked superseded and stop
              surfacing, but stay in the audit history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={busyRuleId !== null}>
              {busyRuleId === confirmDelete?.id ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
              Delete rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}