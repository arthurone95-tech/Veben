"use client";

import * as React from "react";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import {
  getStoredPreference,
  setThemePreference,
  type ThemePreference,
} from "@/components/shared/theme-preference";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const OPTIONS = [
  { value: "system" as const, label: "System", icon: MonitorIcon },
  { value: "light" as const, label: "Light", icon: SunIcon },
  { value: "dark" as const, label: "Dark", icon: MoonIcon },
];

export function AppearanceCard() {
  const [pref, setPref] = React.useState<ThemePreference>(getStoredPreference);

  function select(next: ThemePreference) {
    setPref(next);
    setThemePreference(next);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg font-medium">Theme</CardTitle>
        <CardDescription>Choose how Veben looks on this device.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="inline-flex rounded-lg border border-border p-0.5">
          {OPTIONS.map(({ value, label, icon: Icon }) => (
            <Button
              key={value}
              variant="ghost"
              size="sm"
              aria-pressed={pref === value}
              className={`rounded-md px-3 py-1.5 text-sm ${pref === value ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => select(value)}
            >
              <Icon className="mr-1.5 size-4" />
              {label}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
