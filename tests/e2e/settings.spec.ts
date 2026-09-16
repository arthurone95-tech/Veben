import { test, expect } from "@playwright/test";
import { signIn, gotoResilient } from "./support/helpers";

test.describe("Settings page", () => {
  test("renders every delivered Settings section", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    for (const section of [
      "Account",
      "Appearance",
      "Security",
      "Workspace",
      "Projects",
      "Data & Privacy",
      "About Veben",
    ]) {
      await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }

    // Account card shows the signed-in user's email.
    await expect(page.getByText("e2e@veben.dev").first()).toBeVisible();
  });

  test("changes the appearance theme preference", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    // Appearance is a device preference persisted to localStorage.
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.getByRole("button", { name: "Dark" })).toHaveClass(/bg-muted/);
    await page.getByRole("button", { name: "System" }).click();
    await expect(page.getByRole("button", { name: "System" })).toHaveClass(/bg-muted/);
  });

  test("shows the change-password form for an email-based account", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    await expect(page.getByText("Change password").first()).toBeVisible();
    await expect(page.locator("#current-password")).toBeVisible();
    await expect(page.locator("#new-password")).toBeVisible();
    await expect(page.locator("#confirm-password")).toBeVisible();
  });

  test("opens and cancels the workspace edit form without renaming", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    // The newest seeded workspace (E2E Partial) is the current workspace.
    await expect(page.getByText("E2E Partial")).toBeVisible();
    await page.getByRole("button", { name: "Edit workspace" }).click();
    await expect(page.locator("#workspace-name")).toHaveValue("E2E Partial");
    const workspaceSection = page.getByRole("heading", { name: "Workspace" }).locator("xpath=..");
    await workspaceSection.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Edit workspace" })).toBeVisible();
  });

  test("lists the current workspace's projects in the default-project picker", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    await page.getByLabel("Default project").click();
    await expect(page.getByRole("option", { name: "Partial Project" })).toBeVisible();
    await expect(page.getByRole("option", { name: "No default project" })).toBeVisible();
  });

  test("shows the About Veben card with version and legal links", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    await expect(page.getByText("0.1.0")).toBeVisible();
    await expect(page.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
      "href",
      "/terms",
    );
    await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });
});

test.describe("Help / Support", () => {
  test("opens the docs destination from the sidebar, where the Support links live", async ({
    page,
  }) => {
    await signIn(page);
    await gotoResilient(page, "/settings");

    await page.getByRole("link", { name: "Help / Support" }).click();
    await page.waitForURL(/\/docs/);

    await expect(page.getByRole("heading", { name: "Veben documentation" })).toBeVisible();
    const support = page.getByRole("heading", { name: "Support" });
    await expect(support).toBeVisible();
    await expect(page.getByRole("link", { name: /GitHub repository/ })).toHaveAttribute(
      "href",
      "https://github.com/arthurone95-tech/Veben",
    );
    await expect(page.getByRole("link", { name: /GitHub repository/ })).toHaveAttribute(
      "target",
      "_blank",
    );
  });
});