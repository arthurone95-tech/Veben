import { test, expect } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId, commitsFull, shortSha } from "./support/helpers";

test.describe("Drift journey — empty (no connection)", () => {
  test("plain project shows the connect prompt and blueprint reference", async ({ page }) => {
    await signIn(page);
    await gotoResilient(
      page,
      `/drift?ws=${wsId("plain")}&project=${projectId("plain")}`,
    );

    await expect(page.getByText("Blueprint v1 as reference")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Connect GitHub" })).toBeVisible();
    await expect(
      page.getByText("Connect GitHub and sync this project to pull its commit history."),
    ).toBeVisible();

    const connect = page.getByRole("button", { name: "Connect GitHub" });
    await expect(connect).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" })).toHaveCount(0);
    await expect(page.getByLabel("Select project")).toBeVisible();
  });
});

test.describe("Drift journey — sync, trend and inspect", () => {
  test("syncs commits, grows the trend and traces a commit causally", async ({ page }) => {
    await signIn(page);
    await page.goto(`/drift?ws=${wsId("connected")}&project=${projectId("pending")}`);

    // Initial state: connected but not yet synced.
    await expect(page.getByRole("heading", { name: "No data yet" })).toBeVisible();
    await expect(
      page.getByText("GitHub is connected. Sync this project to pull its commit history."),
    ).toBeVisible();
    await expect(page.getByText("Blueprint v1 as reference")).toBeVisible();

    // First sync pulls the 3 deterministic commits.
    await page.getByRole("button", { name: "Sync now" }).first().click();
    await expect(page.getByText(/Synced 3 commits\./)).toBeVisible();
    // Re-render from the persisted state; the dev RSC refresh can race under load.
    await page.reload();
    await expect(page.getByRole("button", { name: "Inspect major drift" })).toBeVisible();
    await expect(page.getByText("Comparisons use basic lexical fallback.")).toBeVisible();

    // A single point is not enough for the trend chart yet.
    await expect(page.getByRole("heading", { name: "Not enough history" })).toBeVisible();

    // Inspect from the hero opens the causal-trace dialog.
    await page.getByRole("button", { name: "Inspect major drift" }).click();
    await expect(
      page.getByText("Causal trace: Intent → Reason/Evidence → Code → Deployment → Runtime Error."),
    ).toBeVisible();
    await expect(page.getByText("No prompt evidence captured.")).toBeVisible();
    await page.keyboard.press("Escape");

    // Inspect a single commit opens the dedicated inspect page.
    const first = commitsFull("sync")[0];
    // All seeded shas share the "1000000…" prefix, so the Inspect buttons are
    // ambiguous; scope the click to the list item of the target commit.
    await page
      .getByRole("listitem")
      .filter({ hasText: first.message })
      .getByRole("button", { name: `Inspect commit ${shortSha(first.sha)}` })
      .click();
    await page.waitForURL(/\/drift\/inspect\?.*inspection=/);
    await expect(
      page.getByText("Causal trace: Intent → Reason/Evidence → Code → Deployment → Runtime Error."),
    ).toBeVisible();
    await expect(page.getByText("No prompt evidence captured.")).toBeVisible();

    // Second sync renders the deviation trend chart.
    await gotoResilient(
      page,
      `/drift?ws=${wsId("connected")}&project=${projectId("pending")}`,
    );
    await page.getByRole("button", { name: "Sync now" }).first().click();
    await expect(page.getByText(/Synced 3 commits\./)).toBeVisible();
    await page.reload();
    await expect(page.locator(".h-64 svg")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Not enough history" })).toHaveCount(0);
  });
});