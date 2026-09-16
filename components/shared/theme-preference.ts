"use client";

/**
 * Client-only theme preference store (docs/16: dark-first design).
 *
 * `veben-theme` now holds one of "system" | "light" | "dark". An unset value
 * resolves to the dark default so existing users keep today's look until they
 * make an explicit choice in Settings → Appearance.
 */

export type ThemePreference = "system" | "light" | "dark";
export const THEME_KEY = "veben-theme";
export const DEFAULT_THEME: ThemePreference = "dark";

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Maps "system" to the OS preference; otherwise returns the explicit choice. */
export function resolveTheme(pref: ThemePreference): "light" | "dark" {
  if (pref === "system") return systemPrefersDark() ? "dark" : "light";
  return pref;
}

/** Current stored preference, falling back to the dark default when unset. */
export function getStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return DEFAULT_THEME;
  const stored = window.localStorage.getItem(THEME_KEY);
  return stored === "light" || stored === "dark" || stored === "system" ? stored : DEFAULT_THEME;
}

/** Applies a preference to the document without persisting it. */
export function applyThemePreference(pref: ThemePreference) {
  document.documentElement.classList.toggle("dark", resolveTheme(pref) === "dark");
}

/** Persists and applies a preference. */
export function setThemePreference(pref: ThemePreference) {
  window.localStorage.setItem(THEME_KEY, pref);
  applyThemePreference(pref);
}