"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStoredPreference, resolveTheme, setThemePreference } from "./theme-preference";

export function ThemeToggle() {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Toggle theme"
      onClick={() => {
        const next = resolveTheme(getStoredPreference()) === "dark" ? "light" : "dark";
        setThemePreference(next);
      }}
    >
      <SunIcon className="dark:hidden" />
      <MoonIcon className="hidden dark:block" />
    </Button>
  );
}