import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PROJECT_KEY,
  readStoredDefaultProject,
  writeStoredDefaultProject,
} from "@/components/shared/project-default";

const COOKIE = "veben-default-project";

describe("project-default store", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = `${COOKIE}=; path=/; max-age=0`;
  });

  afterEach(() => vi.restoreAllMocks());

  it("returns null when neither cookie nor localStorage is set", () => {
    expect(readStoredDefaultProject()).toBeNull();
  });

  it("persists the id into cookie and localStorage", () => {
    writeStoredDefaultProject("p1");
    expect(window.localStorage.getItem(DEFAULT_PROJECT_KEY)).toBe("p1");
    expect(document.cookie).toContain(COOKIE);
    expect(readStoredDefaultProject()).toBe("p1");
  });

  it("reads a cookie-set value when localStorage is empty", () => {
    document.cookie = `${COOKIE}=p2; path=/; max-age=3600`;
    expect(readStoredDefaultProject()).toBe("p2");
  });

  it("falls back to localStorage when the cookie is absent", () => {
    window.localStorage.setItem(DEFAULT_PROJECT_KEY, "p3");
    expect(readStoredDefaultProject()).toBe("p3");
  });

  it("clears both cookie and localStorage for null", () => {
    writeStoredDefaultProject("p1");
    writeStoredDefaultProject(null);
    expect(window.localStorage.getItem(DEFAULT_PROJECT_KEY)).toBeNull();
    expect(readStoredDefaultProject()).toBeNull();
  });
});