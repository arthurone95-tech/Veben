import { test, expect } from "@playwright/test";
import { signIn } from "./support/helpers";

test.describe("Workspace and project journey", () => {
  test("creates a workspace, a project, switches workspaces and opens Blueprint", async ({ page }) => {
    await signIn(page);

    // Create a new workspace from the app shell.
    await page.getByRole("button", { name: "New workspace" }).click();
    await page.getByRole("heading", { name: "New workspace" }).first().click();
    await page.locator("#ws-name").fill("E2E Scratch");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/projects\?ws=/);

    // New workspace starts empty.
    await expect(page.getByRole("heading", { name: "No projects yet" })).toBeVisible();

    // Create a project inside it.
    await page.getByRole("button", { name: "New Project" }).click();
    await page.getByLabel(/Name/).fill("Scratch Project");
    await page.getByLabel("Repository URL (optional)").fill(
      "https://github.com/e2e-org/pending-repo",
    );
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByText("Scratch Project")).toBeVisible();
    await expect(page.getByText("Not locked")).toBeVisible();

    // Switching back to the seeded Plain workspace shows the seeded projects.
    await page.locator("main").getByLabel("Switch workspace").click();
    await page.getByRole("option", { name: "E2E Plain" }).click();
    await expect(page.getByText("Plain Project")).toBeVisible();
    await expect(page.getByText("Blueprint Project")).toBeVisible();

    // Back to the scratch workspace, open the new project's Blueprint.
    await page.locator("main").getByLabel("Switch workspace").click();
    await page.getByRole("option", { name: "E2E Scratch" }).click();
    await page.getByRole("button", { name: "Open Blueprint for Scratch Project" }).click();
    await page.waitForURL(/\/blueprint\?.*project=/);
    await expect(
      page.getByText("This project has no True North yet. Write your intent below and lock it."),
    ).toBeVisible();
  });
});