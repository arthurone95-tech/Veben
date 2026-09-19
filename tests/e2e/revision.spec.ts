import { test, expect } from "@playwright/test";
import { signIn, wsId, projectId } from "./support/helpers";
import seed from "./support/seed-data.json";

test.describe("Revision journey", () => {
  test("suggests a revision from drift and stages it in the Blueprint editor", async ({ page }) => {
    await signIn(page);
    await page.goto(`/drift?ws=${wsId("connected")}&project=${projectId("revision")}`);

    // The preloaded snapshot has major drift, so suggestion is available.
    await expect(page.getByRole("button", { name: "Inspect major drift" })).toBeVisible();
    await page.getByRole("button", { name: "Suggest revision" }).click();

    // The proposal dialog shows the mock-generated content + reason.
    await expect(page.getByRole("heading", { name: "Suggested revision" })).toBeVisible();
    await expect(page.getByText("Suggested revised Blueprint")).toBeVisible();
    await expect(page.getByText("Proposed reason")).toBeVisible();
    await expect(page.getByText(seed.revisionSuggestion.reason)).toBeVisible();
    await expect(page.getByText(/Revised per the drift review/)).toBeVisible();

    // Cancel first — nothing is staged.
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Suggested revision" })).toHaveCount(0);

    // Review in Blueprint stages the suggestion for the editor.
    await page.getByRole("button", { name: "Suggest revision" }).click();
    await page.getByRole("button", { name: "Review in Blueprint" }).click();
    await page.waitForURL(/\/blueprint\?.*project=/);

    // The apply route drops the workspace param, so re-open the exact project.
    await page.goto(`/blueprint?ws=${wsId("connected")}&project=${projectId("revision")}`);
    await expect(
      page.getByText("Suggested revision loaded — review, then Lock Blueprint to apply."),
    ).toBeVisible();

    await page.getByRole("tab", { name: "Visual" }).click();
    await expect(page.getByRole("textbox", { name: "Blueprint content" })).toHaveText(
      seed.revisionSuggestion.content,
    );

    // The staged suggestion is consumed once.
    await page.reload();
    await expect(
      page.getByText("Suggested revision loaded — review, then Lock Blueprint to apply."),
    ).toHaveCount(0);
    await expect(page.getByText("Locked Blueprint")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Revised per the drift review" }),
    ).toHaveCount(0);
  });
});