import { test, expect } from "@playwright/test";
import { signIn, wsId, projectId } from "./support/helpers";

test.describe("As-Built journey", () => {
  test("capture fails without a repository URL", async ({ page }) => {
    await signIn(page);
    await page.goto(`/as-built?ws=${wsId("plain")}&project=${projectId("plain")}`);

    await expect(page.getByText("No capture yet")).toBeVisible();
    await expect(
      page.getByText("Connect GitHub, Vercel, and Sentry, then capture to see what is live."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Inspect latest" })).toBeVisible();

    await page.getByRole("button", { name: "Capture now" }).click();
    await expect(page.getByText("This project has no repository URL.")).toBeVisible();
  });

  test("captures a full As-Built state from the connected workspace", async ({ page }) => {
    await signIn(page);
    await page.goto(`/as-built?ws=${wsId("connected")}&project=${projectId("asbuilt")}`);

    await expect(page.getByText("No capture yet")).toBeVisible();
    await page.getByRole("button", { name: "Capture now" }).click();

    await expect(page.getByText(/Captured As-Built \(2 commits\)\./)).toBeVisible();
    await expect(page.getByText("ready", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("veben-e2e-prod.vercel.app").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Inspect causal trace" })).toBeVisible();

    // Sentry data is linked to the release.
    await expect(
      page.getByText("TypeError: Cannot read properties of undefined (reading 'push')"),
    ).toBeVisible();
  });

  test("captures a partial As-Built when Sentry is unavailable", async ({ page }) => {
    await signIn(page);
    await page.goto(`/as-built?ws=${wsId("partial")}&project=${projectId("partial")}`);

    await expect(page.getByText("No capture yet")).toBeVisible();
    await page.getByRole("button", { name: "Capture now" }).click();

await expect(page.getByText(/Captured As-Built \(2 commits\)\./)).toBeVisible();
await expect(page.getByText(/Partial capture — Sentry unavailable\./)).toBeVisible();
await expect(page.getByText("veben-e2e-partial.vercel.app").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "No errors in the selected release" })).toBeVisible();
  });
});