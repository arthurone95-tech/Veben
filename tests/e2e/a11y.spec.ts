import { test, expect } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId } from "./support/helpers";
import seed from "./support/seed-data.json";

test.describe("Accessibility journey (desktop)", () => {
  test("core controls expose accessible roles and labels", async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page);
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("connected")}&project=${projectId("revision")}`,
    );

    await expect(page.getByLabel("Select project")).toBeVisible();
    await expect(page.getByLabel("Switch workspace")).toBeVisible();
    await expect(page.getByLabel("Toggle theme")).toBeVisible();

    // The suggestion dialog can be dismissed with Escape and focus returns.
    await gotoResilient(
      page,
      `/drift?ws=${wsId("connected")}&project=${projectId("revision")}`,
      "domcontentloaded",
    );
    const trigger = page.getByRole("button", { name: "Suggest revision" });
    const dialog = page.getByRole("heading", { name: "Suggested revision" });
    // Clicking before the page hydrates is a no-op; re-click until the dialog opens.
    for (let attempt = 0; attempt < 3 && (await dialog.count()) === 0; attempt++) {
      await trigger.click({ timeout: 5_000 }).catch(() => {});
      try {
        await dialog.waitFor({ state: "visible", timeout: 25_000 });
      } catch {
        // Not hydrated yet — try again.
      }
    }
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Foundation rule form works through its labelled input on a project that
    // no other spec mutates (Pending).
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("connected")}&project=${projectId("pending")}`,
    );
    const ruleInput = page.getByLabel("New Foundation rule");
    await expect(ruleInput).toBeVisible();
    await ruleInput.fill(seed.foundationRule);
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByText(seed.foundationRule)).toBeVisible();
  });
});