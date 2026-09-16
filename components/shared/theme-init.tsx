"use client";

import { useEffect } from "react";
import { applyThemePreference, getStoredPreference, type ThemePreference } from "./theme-preference";

/** Applies the stored theme once mounted; defaults to dark (design: dark-first). */
export function ThemeInit() {
  useEffect(() => {
    const pref = getStoredPreference();
    applyThemePreference(pref);

    if (pref !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemePreference("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return null;
}

export { THEME_KEY } from "./theme-preference";
export type { ThemePreference } from "./theme-preference";