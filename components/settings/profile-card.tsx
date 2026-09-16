"use client";

import * as React from "react";
import { Loader2Icon, SaveIcon, XIcon } from "lucide-react";
import { updateProfileAction } from "@/lib/actions/profile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBanner } from "@/components/shared/status-banner";

export type ProfileData = {
  name: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
  provider: string;
};

function formatCreatedDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function providerLabel(raw: string) {
  const lower = raw.toLowerCase();
  if (lower === "github") return "GitHub";
  if (lower === "email") return "Email / password";
  return raw;
}

export function ProfileCard({ profile }: { profile: ProfileData }) {
  const [editing, setEditing] = React.useState(false);
  const [fullName, setFullName] = React.useState(profile.name);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const nameInitial = (fullName || profile.email || "?").charAt(0).toUpperCase();

  const detailRows = (
    <div className="space-y-2 text-sm">
      <div className="flex justify-between">
        <span className="text-muted-foreground">Email</span>
        <span>{profile.email}</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted-foreground">Account created</span>
        <span>{formatCreatedDate(profile.createdAt)}</span>
      </div>
      <div className="flex justify-between">
        <span className="text-muted-foreground">Auth provider</span>
        <span>{providerLabel(profile.provider)}</span>
      </div>
    </div>
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const result = await updateProfileAction({ fullName });
      if (result.ok) {
        setEditing(false);
        setSuccess("Profile updated.");
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    setFullName(profile.name);
    setError(null);
    setSuccess(null);
    setEditing(false);
  }

  if (!editing) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg font-medium">Profile</CardTitle>
          <CardDescription>Your personal account details.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {success ? <StatusBanner tone="success">{success}</StatusBanner> : null}
          <div className="flex items-center gap-4">
            <Avatar size="lg">
              {profile.avatarUrl ? <AvatarImage src={profile.avatarUrl} /> : null}
              <AvatarFallback className="text-sm">{nameInitial}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-medium">{profile.name || "Unnamed"}</p>
              <p className="truncate text-sm text-muted-foreground">{profile.email}</p>
            </div>
          </div>
          {detailRows}
        </CardContent>
        <CardFooter>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit profile
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Edit profile</CardTitle>
        <CardDescription>Update your name.</CardDescription>
      </CardHeader>
      <form onSubmit={handleSave}>
        <CardContent className="space-y-4">
          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
          <div className="flex items-center gap-4">
            <Avatar size="lg">
              {profile.avatarUrl ? <AvatarImage src={profile.avatarUrl} /> : null}
              <AvatarFallback className="text-sm">{nameInitial}</AvatarFallback>
            </Avatar>
            <p className="text-sm text-muted-foreground">{profile.email}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fullName" className="text-sm">Name</Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              maxLength={100}
              autoComplete="name"
            />
          </div>
          {detailRows}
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