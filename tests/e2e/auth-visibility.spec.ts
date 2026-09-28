import { test, expect } from "@playwright/test";

function toggleColor(theme: "dark" | "light"): string {
  return theme === "dark" ? "rgb(231, 234, 242)" : "rgb(10, 15, 30)";
}

test.describe("Password visibility toggle", () => {
  for (const path of ["/login", "/signup"]) {
    test(`${path} shows an eye toggle that reveals and hides the password once typed`, async ({ page }) => {
      await page.goto(path);

      const input = page.locator("#password");
      await expect(input).toHaveAttribute("type", "password");
      await expect(page.getByRole("button", { name: "Show password" })).not.toBeVisible();

      await input.fill("secret-pass");
      await expect(page.getByRole("button", { name: "Show password" })).toBeVisible();

      await page.getByRole("button", { name: "Show password" }).click();
      await expect(input).toHaveAttribute("type", "text");
      await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();

      await page.getByRole("button", { name: "Hide password" }).click();
      await expect(input).toHaveAttribute("type", "password");
    });
  }

  test("eye icon is white in dark theme and black in light theme", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#password").fill("secret-pass");

    const toggle = page.getByRole("button", { name: "Show password" });
    await expect(toggle).toBeVisible();

    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect(toggle).toHaveCSS("color", toggleColor("dark"));

    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    await expect(toggle).toHaveCSS("color", toggleColor("light"));
  });
});
