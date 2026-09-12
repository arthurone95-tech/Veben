import { test, expect } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId, commitsFull, shortSha } from "./support/helpers";
import seed from "./support/seed-data.json";

test.describe("Foundation journey", () => {
  test("rules alert on breach, can be paused and deleted", async ({ page }) => {
    await signIn(page);
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("connected")}&project=${projectId("foundation")}`,
    );

    // The rules card fetches its list client-side; a cold fetch can outlive the
    // in-suite pool, so give the empty-state a generous window.
    await expect(
      page.getByRole("heading", { name: "No Foundation rules yet" }),
    ).toBeVisible({ timeout: 30_000 });

    // Add the rule.
    const ruleInput = page.getByLabel("New Foundation rule");
    await ruleInput.fill(seed.foundationRule);
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByText(seed.foundationRule)).toBeVisible();
    await expect(page.getByText("Active")).toBeVisible();

    // Pause then re-activate.
    await page.getByRole("button", { name: `Pause rule ${seed.foundationRule}` }).click();
    await expect(page.getByText("Paused")).toBeVisible();
    await page.getByRole("button", { name: `Activate rule ${seed.foundationRule}` }).click();
    await expect(page.getByText("Active")).toBeVisible();

    // Sync the foundation repo, which breaches the rule.
    await gotoResilient(
      page,
      `/drift?ws=${wsId("connected")}&project=${projectId("foundation")}`,
    );
    await page.getByRole("button", { name: "Sync now" }).first().click();
    await expect(page.getByText(/Synced 3 commits\./)).toBeVisible();
    // Re-render from the persisted state; the dev RSC refresh can race under load.
    await page.reload();

    const breaching = commitsFull("foundation").find((c) => c.message.includes("api keys"));
    await expect(page.getByText("Foundation alerts")).toBeVisible();
    await expect(
      page.getByText("Non-negotiable constraints that the latest commits breached."),
    ).toBeVisible();
    await expect(page.getByText(seed.foundationRule)).toBeVisible();
    // The alert paragraph renders "sha — message" as one text node; the bare
    // sha also appears in every recent-commit row, so match the full line.
    if (breaching) {
      await expect(
        page.getByText(`${shortSha(breaching.sha)} — ${breaching.message}`),
      ).toBeVisible();
    }
    await expect(page.getByText("Independent of the deviation score.")).toBeVisible();

    // Delete the rule: alerts stop surfacing but stay archived.
    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("connected")}&project=${projectId("foundation")}`,
    );
    await page.getByRole("button", { name: `Delete rule ${seed.foundationRule}` }).click();
    await expect(page.getByRole("heading", { name: "Delete Foundation rule?" })).toBeVisible();
    await page.getByRole("button", { name: "Delete rule" }).click();
    await expect(page.getByText(seed.foundationRule)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "No Foundation rules yet" })).toBeVisible();

    await gotoResilient(
      page,
      `/drift?ws=${wsId("connected")}&project=${projectId("foundation")}`,
    );
    await expect(page.getByText("Foundation alerts")).toHaveCount(0);
  });
});