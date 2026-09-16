"use client";

import * as React from "react";
import { InfoIcon, Loader2Icon, SaveIcon, XIcon } from "lucide-react";
import { changePasswordAction } from "@/lib/actions/security";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/components/shared/status-banner";

function providerDisplayName(provider: string) {
  if (provider === "github") return "GitHub";
  if (provider === "google") return "Google";
  return "your provider";
}

/** Settings → Security: change the account password. Auth providers, MFA, and
 *  session management remain out of scope (Settings plan §5; docs/08 §1).
 *  OAuth-only accounts have no Veben password, so the change form is replaced
 *  with an informational note instead. */
export function SecurityCard({ hasPassword = true, provider = "unknown" }: {
  hasPassword?: boolean;
  provider?: string;
}) {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (!hasPassword) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-medium">Sign-in method</CardTitle>
          <CardDescription>How you authenticate with Veben.</CardDescription>
        </CardHeader>
        <CardContent>
          <StatusBanner tone="info">
            <InfoIcon className="mt-0.5 size-4 shrink-0" />
            <span>
              You signed in with {providerDisplayName(provider)}. Your {providerDisplayName(provider)} account
              manages this sign-in, so no Veben password is set. To change your {providerDisplayName(provider)}
              password, use {providerDisplayName(provider)}&apos;s own account settings.
            </span>
          </StatusBanner>
        </CardContent>
      </Card>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const result = await changePasswordAction({
        currentPassword,
        newPassword,
      });
      if (result.ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setSuccess("Password changed.");
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setSuccess(null);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Change password</CardTitle>
        <CardDescription>Update the password used to sign in to your account.</CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4">
          {success ? <StatusBanner tone="success">{success}</StatusBanner> : null}
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
          <div className="space-y-2">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">At least 8 characters.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm new password</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
        </CardContent>
        <CardFooter className="gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
            Save changes
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleCancel} disabled={busy}>
            <XIcon />
            Cancel
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}