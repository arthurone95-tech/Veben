import { test, expect, type Page } from "@playwright/test";
import { signIn, gotoResilient, wsId, projectId } from "./support/helpers";

async function expectNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth).toBeLessThanOrEqual(dims.clientWidth + 1);
}

test.describe("Accessibility journey (mobile)", () => {
  test("no horizontal overflow on the core screens", async ({ page }) => {
    await signIn(page);
    await gotoResilient(page, `/projects?ws=${wsId("plain")}`);
    await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
    await expect(page.getByLabel("Filter projects")).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await gotoResilient(
      page,
      `/blueprint?ws=${wsId("connected")}&project=${projectId("revision")}`,
    );
    await expect(page.getByRole("heading", { name: "Current Blueprint" })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await gotoResilient(page, `/drift?ws=${wsId("connected")}&project=${projectId("revision")}`);
    await expect(page.getByRole("button", { name: "Suggest revision" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});