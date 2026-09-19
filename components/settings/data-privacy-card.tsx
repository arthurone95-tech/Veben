"use client";

import * as React from "react";
import { DownloadIcon } from "lucide-react";
import { readStoredOptOut, writeStoredOptOut } from "@/components/shared/privacy-preference";
import { exportDataAction } from "@/lib/actions/data";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { StatusBanner } from "@/components/shared/status-banner";

/** Settings → Data & Privacy: usage-analytics opt-out and a portable copy of
 *  the user's data (Settings plan §6). */
export function DataPrivacyCard() {
  const [optedOut, setOptedOut] = React.useState<boolean>(() => readStoredOptOut());
  const [saved, setSaved] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);
  const [downloaded, setDownloaded] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function handleAnalyticsChange(enabled: boolean) {
    const nextOptedOut = !enabled;
    setOptedOut(nextOptedOut);
    writeStoredOptOut(nextOptedOut);
    setSaved(true);
  }

  async function handleDownload() {
    setDownloading(true);
    setError(null);
    setDownloaded(false);
    try {
      const result = await exportDataAction();
      if (!result.ok) {
        setError("Could not prepare your data. Please try again.");
        return;
      }
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `veben-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setDownloaded(true);
    } catch {
      setError("Could not prepare your data. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Data & privacy</CardTitle>
        <CardDescription>Control usage analytics and download a copy of your data.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {saved ? <StatusBanner tone="success">Analytics preference updated.</StatusBanner> : null}
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="usage-analytics" className="font-medium">
              Usage analytics
            </Label>
            <p className="text-sm text-muted-foreground">
              Help improve Veben by sending anonymous product-usage events. You can change this
              anytime; it applies across your devices when signed in.
            </p>
          </div>
          <Switch id="usage-analytics" checked={!optedOut} onCheckedChange={handleAnalyticsChange} aria-label="Usage analytics" />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">Download your data</p>
            <p className="text-sm text-muted-foreground">
              Get a JSON copy of your workspaces, projects, blueprints, and foundations.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={handleDownload} disabled={downloading}>
            <DownloadIcon className="mr-1.5 size-4" />
            {downloading ? "Preparing…" : "Download"}
          </Button>
        </div>
      </CardContent>
      {error ? (
        <CardFooter>
          <StatusBanner tone="error">{error}</StatusBanner>
        </CardFooter>
      ) : null}
      {downloaded ? (
        <CardFooter>
          <StatusBanner tone="success">Your data has been downloaded.</StatusBanner>
        </CardFooter>
      ) : null}
    </Card>
  );
}