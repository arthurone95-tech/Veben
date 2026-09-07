"use client";

import { useEffect } from "react";

const THEME_KEY = "veben-theme";

/** Applies the stored theme once mounted; defaults to dark (design: dark-first). */
export function ThemeInit() {
  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_KEY);
    const dark = stored ? stored === "dark" : true;
    document.documentElement.classList.toggle("dark", dark);
  }, []);
  return null;
}

export { THEME_KEY };