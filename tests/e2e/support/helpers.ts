import { expect, type Page } from "@playwright/test";
import seed from "./seed-data.json";

export const userEmail = process.env.E2E_TEST_USER_EMAIL ?? seed.userEmail;
export const userPassword = process.env.E2E_TEST_USER_PASSWORD ?? seed.userPassword;

export function wsId(key: string): string {
  const ws = seed.workspaces.find((w) => w.key === key);
  if (!ws) throw new Error(`Unknown workspace key: ${key}`);
  return ws.id;
}

export function projectId(key: string): string {
  const project = seed.projects.find((p) => p.key === key);
  if (!project) throw new Error(`Unknown project key: ${key}`);
  return project.id;
}

export function commitsFull(key: keyof typeof seed.commits) {
  if (key === "sync") return seed.commits.sync;
  return seed.commits[key];
}

export function shortSha(full: string): string {
  return full.slice(0, 7);
}

export function signedInUrl(page: Page): Promise<void> {
  return page.waitForURL(/\/projects/);
}

/** Signs in as the seeded E2E user from the login form. */
export async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(userEmail);
  await page.locator("#password").fill(userPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await signedInUrl(page);
  // Let the post-login navigation settle so the next goto never races an
  // in-flight RSC request (which aborts as "ERR_ABORTED; frame detached").
  await page.waitForLoadState("load");
}

/**
 * Goto that retries when a hard navigation is aborted by an in-flight
 * request from the previous navigation (a dev-server under load can interrupt
 * the streaming render with "ERR_ABORTED; frame detached"). Both failure modes
 * self-heal on a retry once the cold route has compiled, so we handle the
 * most common case: a single abort, wait briefly, then re-navigate.
 */
export async function gotoResilient(
  page: Page,
  url: string,
  waitUntil: "load" | "domcontentloaded" = "load",
): Promise<void> {
  try {
    await page.goto(url, { waitUntil, timeout: 90_000 });
  } catch (err) {
    if (err instanceof Error && /ERR_ABORTED/.test(err.message)) {
      await page.waitForTimeout(1_500);
      await page.goto(url, { waitUntil, timeout: 90_000 });
    } else {
      throw err;
    }
  }
}

/** Signs out through the user menu in the app shell. */
export async function signOut(page: Page): Promise<void> {
  await page.getByText(userEmail, { exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
}

export { expect };