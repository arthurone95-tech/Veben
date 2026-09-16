import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyThemePreference,
  DEFAULT_THEME,
  getStoredPreference,
  resolveTheme,
  setThemePreference,
  THEME_KEY,
} from "@/components/shared/theme-preference";

function mockMatchMedia(dark: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: dark,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("theme-preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  describe("getStoredPreference", () => {
    it("falls back to the dark default when nothing is stored", () => {
      expect(getStoredPreference()).toBe(DEFAULT_THEME);
    });

    it("returns the stored value when valid", () => {
      window.localStorage.setItem(THEME_KEY, "light");
      expect(getStoredPreference()).toBe("light");
      window.localStorage.setItem(THEME_KEY, "system");
      expect(getStoredPreference()).toBe("system");
    });
  });

  describe("resolveTheme", () => {
    it("maps system to the OS preference", () => {
      mockMatchMedia(true);
      expect(resolveTheme("system")).toBe("dark");
      mockMatchMedia(false);
      expect(resolveTheme("system")).toBe("light");
    });

    it("returns explicit choices unchanged", () => {
      expect(resolveTheme("dark")).toBe("dark");
      expect(resolveTheme("light")).toBe("light");
    });
  });

  describe("applyThemePreference", () => {
    it("toggles the dark class for dark", () => {
      applyThemePreference("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    it("removes the dark class for light", () => {
      document.documentElement.classList.add("dark");
      applyThemePreference("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });

  describe("setThemePreference", () => {
    it("persists and applies the choice", () => {
      mockMatchMedia(false);
      setThemePreference("system");
      expect(window.localStorage.getItem(THEME_KEY)).toBe("system");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });
  });
});