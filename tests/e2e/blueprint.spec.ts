import { test, expect } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId } from "./support/helpers";
import seed from "./support/seed-data.json";

test.describe("Blueprint journey", () => {
  test("create, revise and diff the True North", async ({ page }) => {
    test.setTimeout(240_000);
    await signIn(page);
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("plain")}&project=${projectId("blueprint")}`,
    );

    // No True North yet.
    await expect(
      page.getByText("This project has no True North yet. Write your intent below and lock it."),
    ).toBeVisible();
    await expect(page.getByText("Not locked")).toBeVisible();

    // First lock creates version 1 (Raw editor).
    await page.getByRole("tab", { name: "Raw" }).click();
    const editor = page.getByPlaceholder("Write the True North as plain text or Markdown…");
    await expect(editor).toBeVisible();
    await editor.fill(seed.blueprintContent);
    await page.getByRole("button", { name: "Lock Blueprint" }).click();

    await expect(page.getByText("Blueprint locked as version 1.")).toBeVisible();
    await expect(page.getByText("v1 · Locked")).toBeVisible();

    // An "Initial Blueprint" revision is archived automatically.
    await expect(page.getByText("Initial Blueprint")).toBeVisible();
    const diffNav = page.waitForURL(/\/blueprint\/diff\?.*revision=/, { timeout: 45_000 });
    await page.getByRole("button", { name: "View diff" }).first().click();
    await diffNav.catch(async () => {
      // The SPA push can stall while the cold /blueprint/diff route compiles.
      if (/\/blueprint\/diff\?.*revision=/.test(page.url())) return;
      await page.getByRole("button", { name: "View diff" }).first().click({ timeout: 15_000 });
      await page.waitForURL(/\/blueprint\/diff\?.*revision=/, { timeout: 60_000 });
    });

    // Revise: unlock, change the content, lock again with a written reason.
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("plain")}&project=${projectId("blueprint")}`,
    );
    await page.getByRole("button", { name: "Edit" }).click();
    // The editor opens on the Visual tab after unlocking; the Raw textarea
    // only renders once that tab is selected.
    await page.getByRole("tab", { name: "Raw" }).click();
    const editorAfterUnlock = page.getByPlaceholder("Write the True North as plain text or Markdown…");
    await expect(editorAfterUnlock).toBeVisible();
    // Wait for the unlocked editor to settle on the persisted content: filling
    // during the post-unlock re-render gets the input reset to the server value.
    await expect(editorAfterUnlock).toHaveValue(seed.blueprintContent);
    const revised = `${seed.blueprintContent} Revised for the E2E revision flow.`;
    await editorAfterUnlock.fill(revised);
    await expect(editorAfterUnlock).toHaveValue(revised);

    await page.getByRole("button", { name: "Lock Blueprint" }).click();
    await expect(page.getByRole("heading", { name: "Create Revision" })).toBeVisible();
    const archive = page.getByRole("button", { name: "Archive & Set New True North" });
    await expect(archive).toBeDisabled();
    await page.locator("#rev-reason").fill("Realigned for the E2E revision flow.");
    await expect(archive).toBeEnabled();
    await archive.click();

    await expect(page.getByText("Blueprint locked as version 2.")).toBeVisible();
    await expect(page.getByText("v2 · Locked")).toBeVisible();
    await expect(page.getByText("Initial Blueprint")).toBeVisible();
    await expect(page.getByText("Realigned for the E2E revision flow.")).toBeVisible();
  });
});