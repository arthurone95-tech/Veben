import { test, expect, type Page } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId, commitsFull, shortSha } from "./support/helpers";
import seed from "./support/seed-data.json";

const FOUNDATION_BLUEPRINT = `/blueprint?ws=${wsId("connected")}&project=${projectId("foundation")}`;
const FOUNDATION_DRIFT = `/drift?ws=${wsId("connected")}&project=${projectId("foundation")}`;

/**
 * The E2E database is a shared fixture across tests in a run (reset happens
 * once in global-setup). When a prior test aborts mid-way it can leave rules
 * behind, so each journey starts by deleting every existing rule for the
 * Foundation project. This keeps the two scenarios independent.
 */
async function clearFoundationRules(page: Page, blueprintUrl = FOUNDATION_BLUEPRINT): Promise<void> {
  // domcontentloaded: the window "load" event can stall for a long time on a
  // cold route under the dev server; the assertions below auto-wait for the
  // actual card contents regardless.
  await gotoResilient(page, blueprintUrl, "domcontentloaded");
  const trash = page.getByRole("button", { name: /^Delete rule / });
  await expect(
    page.getByRole("heading", { name: "No Foundation rules yet" }).or(trash.first()),
  ).toBeVisible({ timeout: 30_000 });

  while ((await trash.count()) > 0) {
    await trash.first().click();
    await expect(page.getByRole("heading", { name: "Delete Foundation rule?" })).toBeVisible();
    await page.getByRole("button", { name: "Delete rule", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Delete Foundation rule?" })).not.toBeVisible();
  }

  await expect(page.getByRole("heading", { name: "No Foundation rules yet" })).toBeVisible();
}

test.describe("Foundation journey", () => {
  test.describe.configure({ timeout: 420_000 });

  test("rules alert on an evidence-backed breach, not on mention-only commits", async ({ page }) => {
    await signIn(page);
    await clearFoundationRules(page);

    // Add the rule.
    const ruleInput = page.getByLabel("New Foundation rule");
    await ruleInput.fill(seed.foundationRule);
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByText(seed.foundationRule)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Active")).toBeVisible({ timeout: 30_000 });

    // Pause then re-activate.
    await page.getByRole("switch", { name: `Pause rule ${seed.foundationRule}` }).click();
    await expect(page.getByText("Paused")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("switch", { name: `Activate rule ${seed.foundationRule}` }).click();
    await expect(page.getByText("Active")).toBeVisible({ timeout: 30_000 });

    // The foundation repo has a commit that mentions api keys but only touches
    // source files (satisfied), and one commit that commits real-looking
    // credentials (violated by file path, not by message keyword).
    const breaching = commitsFull("foundation").find((c) =>
      c.files.includes("config/credentials.json"),
    );
    const mention = commitsFull("foundation").find((c) => c.message.includes("api key rotation"));

    await gotoResilient(page, FOUNDATION_DRIFT, "domcontentloaded");
    await page.getByRole("button", { name: "Sync now" }).first().click();
    // Sync completion is signaled durably by the recent-commits feed appearing
    // (the transient "Synced 3 commits." banner can be lost to the slow dev
    // server). Drift starts empty before the first sync.
    const firstSyncCommit = commitsFull("foundation")[0].message;
    await expect(page.getByText(firstSyncCommit)).toBeVisible({ timeout: 120_000 });
    // Re-render from the persisted state; the dev RSC refresh can race under load.
    await page.reload();

    await expect(page.getByText("Foundation alerts")).toBeVisible({ timeout: 60_000 });
    await expect(
      page.getByText("Non-negotiable constraints that recent commits breached."),
    ).toBeVisible();
    await expect(page.getByText("Independent of the deviation score.")).toBeVisible();

    // Scoped to the alerts list: every claim below is about the breach, never
    // about the unrelated commits the Drift feed shows separately.
    const alertsList = page.getByTestId("foundation-alerts-list");
    await expect(alertsList.getByText(seed.foundationRule, { exact: true })).toBeVisible();
    await expect(alertsList.getByText("violated", { exact: true })).toBeVisible();
    await expect(alertsList.getByText("config/credentials.json")).toBeVisible();

    // The offender is surfaced with its commit line.
    if (breaching) {
      await expect(
        alertsList.getByText(`${shortSha(breaching.sha)} — ${breaching.message}`),
      ).toBeVisible();
    }
    // Mentioning "api keys" in a message or feature name is NOT a breach.
    if (mention) {
      await expect(alertsList.getByText(mention.message)).toHaveCount(0);
    }

    // Delete the rule: alerts stop surfacing but stay archived.
    await gotoResilient(page, FOUNDATION_BLUEPRINT, "domcontentloaded");
    await page.getByRole("button", { name: `Delete rule ${seed.foundationRule}` }).click();
    await expect(page.getByRole("heading", { name: "Delete Foundation rule?" })).toBeVisible();
    await page.getByRole("button", { name: "Delete rule", exact: true }).click();
    await expect(page.getByText(seed.foundationRule)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "No Foundation rules yet" })).toBeVisible();

    await gotoResilient(page, FOUNDATION_DRIFT, "domcontentloaded");
    await expect(page.getByText("Foundation alerts")).toHaveCount(0, { timeout: 30_000 });
  });

  test("semantic-only rules stay at Insufficient Evidence and never alert", async ({ page }) => {
    await signIn(page);
    await clearFoundationRules(page);

    // Add a rule with no deterministic vocabulary: the engine must not
    // fabricate a violation and must not surface an alert (docs/14 #65).
    const semanticRule = "the mobile app must work without an internet connection";
    const ruleInput = page.getByLabel("New Foundation rule");
    await ruleInput.fill(semanticRule);
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByText(semanticRule)).toBeVisible({ timeout: 30_000 });

    await gotoResilient(page, FOUNDATION_DRIFT, "domcontentloaded");
    await page.getByRole("button", { name: "Sync now" }).first().click();
    await expect(page.getByText(commitsFull("foundation")[0].message)).toBeVisible({
      timeout: 120_000,
    });
    await page.reload();
    await expect(page.getByText("Foundation alerts")).toHaveCount(0, { timeout: 30_000 });
  });
});