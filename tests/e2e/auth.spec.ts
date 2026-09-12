import { test, expect } from "@playwright/test";
import { signIn, signOut, userPassword, userEmail } from "./support/helpers";

test.describe("Authentication journey", () => {
  test("guest is redirected from a protected page to the login form", async ({ page }) => {
    await page.goto("/projects");
    await page.waitForURL(/\/login/);
    await expect(page.locator("#email")).toBeVisible();
  });

  test("signing up with a new email shows the confirmation notice", async ({ page }) => {
    const email = `e2e-signup-${Date.now()}@gmail.com`;
    await page.goto("/signup");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(userPassword);
    // Supabase rate-limits confirmation emails per clock hour. Retry so a
    // fresh quota window is used; the notice only appears on success.
    const notice = page.getByText("Check your email to confirm your account, then sign in.");
    const attemptSignup = async () => {
      await page.getByRole("button", { name: /Create account/ }).click();
      try {
        await notice.waitFor({ state: "visible", timeout: 10_000 });
        return true;
      } catch {
        return false;
      }
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await attemptSignup()) break;
      await page.waitForTimeout(3_000);
    }
    await expect(notice).toBeVisible();
  });

  test("seeded user signs in and lands on Projects", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
    await expect(page.getByText(userEmail, { exact: true })).toBeVisible();
  });

  test("a signed-in user visiting /login is sent back to /projects", async ({ page }) => {
    await signIn(page);
    await page.goto("/login");
    await page.waitForURL(/\/projects/);
  });

  test("signing out returns to /login and protects routes again", async ({ page }) => {
    await signIn(page);
    await signOut(page);
    await page.goto("/projects");
    await page.waitForURL(/\/login/);
  });
});