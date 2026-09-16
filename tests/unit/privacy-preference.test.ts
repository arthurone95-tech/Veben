import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ANALYTICS_OPT_OUT_COOKIE,
  ANALYTICS_OPT_OUT_KEY,
  readStoredOptOut,
  writeStoredOptOut,
} from "@/components/shared/privacy-preference";

describe("privacy-preference (analytics opt-out store)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = `${ANALYTICS_OPT_OUT_COOKIE}=; path=/; max-age=0`;
  });

  afterEach(() => {
    window.localStorage.clear();
    document.cookie = `${ANALYTICS_OPT_OUT_COOKIE}=; path=/; max-age=0`;
  });

  it("defaults to tracked (not opted out) when nothing is stored", () => {
    expect(readStoredOptOut()).toBe(false);
  });

  it("persists an opt-out to both cookie and localStorage", () => {
    writeStoredOptOut(true);
    expect(readStoredOptOut()).toBe(true);
    expect(window.localStorage.getItem(ANALYTICS_OPT_OUT_KEY)).toBe("1");
    expect(document.cookie).toContain(`${ANALYTICS_OPT_OUT_COOKIE}=1`);
  });

  it("clears the opt-out on writeStoredOptOut(false)", () => {
    writeStoredOptOut(true);
    writeStoredOptOut(false);
    expect(readStoredOptOut()).toBe(false);
    expect(window.localStorage.getItem(ANALYTICS_OPT_OUT_KEY)).toBeNull();
    expect(document.cookie).not.toContain(`${ANALYTICS_OPT_OUT_COOKIE}=1`);
  });

  it("reads the cookie first when it disagrees with localStorage", () => {
    window.localStorage.setItem(ANALYTICS_OPT_OUT_KEY, "1");
    document.cookie = `${ANALYTICS_OPT_OUT_COOKIE}=0; path=/; samesite=lax`;
    expect(readStoredOptOut()).toBe(false);
  });
});