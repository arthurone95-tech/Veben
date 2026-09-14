"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon, Loader2Icon, SaveIcon } from "lucide-react";
import {
  probeProviderTokenAction,
  setProviderConfigAction,
} from "@/lib/actions/connections";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBanner } from "@/components/shared/status-banner";

type DialogProvider = "vercel" | "sentry";

interface Target {
  id: string;
  label: string;
}

/** Connect a token-based provider (Vercel / Sentry) in two steps. */
export function TokenConnectDialog({
  provider,
  workspaceId,
  open,
  onOpenChange,
  onConnected,
}: {
  provider: DialogProvider;
  workspaceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConnected?: (provider: DialogProvider) => void;
}) {
  const router = useRouter();
  const [token, setToken] = React.useState("");
  const [step, setStep] = React.useState<"token" | "scope">("token");
  const [login, setLogin] = React.useState("");
  const [targets, setTargets] = React.useState<Target[]>([]);
  const [projects, setProjects] = React.useState<Target[]>([]);
  const [selectedTarget, setSelectedTarget] = React.useState("");
  const [selectedProject, setSelectedProject] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const isVercel = provider === "vercel";

  function reset() {
    setToken("");
    setStep("token");
    setLogin("");
    setTargets([]);
    setProjects([]);
    setSelectedTarget("");
    setSelectedProject("");
    setError(null);
  }

  React.useEffect(() => {
    if (open) reset();
  }, [open]);

  function changeTarget(id: string | null) {
    if (!id) return;
    setSelectedTarget(id);
    setSelectedProject("");
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    probeProviderTokenAction(workspaceId, provider, token, isVercel ? { teamId: id } : { org: id })
      .then((result) => {
        if (result.ok) {
          setLogin(result.login);
          setProjects(
            (result.projects ?? []).map((p) =>
              "slug" in p ? { id: p.slug, label: p.name } : { id: p.id, label: p.name },
            ),
          );
        } else {
          setError(result.error);
        }
      })
      .finally(() => setLoading(false));
  }

  async function verify() {
    if (!workspaceId || !token.trim()) return;
    setLoading(true);
    setError(null);
    const result = await probeProviderTokenAction(workspaceId, provider, token.trim());
    setLoading(false);
    if (result.ok) {
      setLogin(result.login);
      setTargets(
        (result.teams ?? result.orgs ?? []).map((t) => {
          const targetId = isVercel ? ("id" in t && typeof t.id === "string" && t.id ? t.id : t.slug) : t.slug;
          return { id: targetId, label: t.name ?? t.slug };
        }),
      );
      setStep("scope");
    } else {
      setError(result.error);
    }
  }

  async function save() {
    if (!workspaceId || !selectedProject) return;
    setLoading(true);
    setError(null);
    const result = await setProviderConfigAction(
      workspaceId,
      provider,
      isVercel ? { teamId: selectedTarget, projectId: selectedProject } : { org: selectedTarget, project: selectedProject },
    );
    setLoading(false);
    if (result.ok) {
      router.refresh();
      onOpenChange(false);
      onConnected?.(provider);
    } else {
      setError(result.error);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {step === "scope" ? (
              <Button variant="ghost" size="icon-xs" aria-label="Back" onClick={() => setStep("token")} disabled={loading}>
                <ChevronLeftIcon />
              </Button>
            ) : null}
            Connect {isVercel ? "Vercel" : "Sentry"}
          </DialogTitle>
          <DialogDescription>
            {step === "token"
              ? "Paste an API token from your account. It is encrypted at rest and only used to read data."
              : `Pick the ${isVercel ? "team and project" : "organization and project"} to read from.`}
          </DialogDescription>
        </DialogHeader>

        {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}

        {step === "token" ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${provider}-token`}>API token</Label>
              <Input
                id={`${provider}-token`}
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={isVercel ? "Paste your Vercel access token" : "Paste your Sentry auth token"}
                autoComplete="off"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {isVercel
                ? "Create a token under Vercel → Settings → Tokens (read access)."
                : "Create a token under Sentry → Auth Tokens with project:read and org:read."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Connected as {login}.</p>
            <div className="space-y-1.5">
              <Label htmlFor={`${provider}-target`}>{isVercel ? "Team" : "Organization"}</Label>
              <Select value={selectedTarget} onValueChange={changeTarget} disabled={loading}>
                <SelectTrigger id={`${provider}-target`}>
                  <SelectValue placeholder={`Select ${isVercel ? "team" : "org"}`} />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${provider}-project`}>Project</Label>
              <Select value={selectedProject} onValueChange={(v) => v && setSelectedProject(v)} disabled={!projects.length || loading}>                <SelectTrigger id={`${provider}-project`}>
                  <SelectValue placeholder={loading ? "Loading…" : "Select project"} />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <DialogFooter>
          {step === "token" ? (
            <Button onClick={verify} disabled={!token.trim() || loading}>
              {loading ? <Loader2Icon className="animate-spin" /> : null}
              Verify &amp; load
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep("token")} disabled={loading}>
                Back
              </Button>
              <Button onClick={save} disabled={!selectedProject || loading}>
                {loading ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
                Save connection
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}