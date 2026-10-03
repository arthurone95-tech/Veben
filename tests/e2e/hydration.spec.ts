import { test, expect, type Page, type ConsoleMessage } from "@playwright/test";
import { signIn, wsId, projectId } from "./support/helpers";

/**
 * Hydration verification (Part 8).
 *
 * Loads every dashboard route in a real browser and fails on any React
 * hydration diagnostic. This is the authoritative check because it runs the
 * real server render and the real client hydration, in both dev and preview
 * (production build) modes, rather than inferring the result from a unit test.
 */

const ROUTES: { name: string; url: string }[] = [
  { name: "Overview", url: `/overview?ws=${wsId("connected")}` },
  { name: "Projects", url: `/projects?ws=${wsId("connected")}` },
  // The project-scoped paths are the real routes now. The section-first paths
  // (e.g. /drift?project=…) still resolve, but only by redirecting here, so
  // visiting them tested the redirect rather than the page being hydrated.
  { name: "Project root", url: `/projects/${projectId("foundation")}?ws=${wsId("connected")}` },
  { name: "Drift", url: `/projects/${projectId("foundation")}/drift?ws=${wsId("connected")}` },
  { name: "Foundation violations", url: `/projects/${projectId("foundation")}/drift/foundation-violations?ws=${wsId("connected")}` },
  { name: "Blueprint", url: `/projects/${projectId("blueprint")}/blueprint?ws=${wsId("connected")}` },
  { name: "As-Built", url: `/projects/${projectId("asbuilt")}/as-built?ws=${wsId("connected")}` },
  { name: "Inspect", url: `/projects/${projectId("revision")}/inspect?ws=${wsId("connected")}` },
  { name: "Project History", url: `/projects/${projectId("foundation")}/history?ws=${wsId("connected")}` },
  { name: "History", url: `/history?ws=${wsId("connected")}` },
  { name: "Settings", url: `/settings?ws=${wsId("connected")}` },
  { name: "Connections", url: `/connections?ws=${wsId("connected")}` },
];

const HYDRATION_PATTERNS = [
  /hydrat/i,
  /did not match/i,
  /server rendered HTML didn't match/i,
  /Text content does not match/i,
  /There was an error while hydrating/i,
];

/**
 * Cold routes can exceed the default navigation timeout, and the shared helper
 * only retries aborted navigations, not timeouts. This retries a timed-out
 * navigation too, which is what a cold compile actually produces.
 */
async function gotoWithRetry(page: Page, url: string, attempt = 1): Promise<void> {
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180_000 });
  } catch (err) {
    if (attempt >= 3) throw err;
    console.log(`  (nav attempt ${attempt} failed: ${(err as Error).message.split("\n")[0]}; retrying)`);
    await page.waitForTimeout(3_000);
    await gotoWithRetry(page, url, attempt + 1);
  }
}

function collectHydrationIssues(page: Page): { issues: string[]; errors: string[] } {
  const issues: string[] = [];
  const errors: string[] = [];
  page.on("console", (msg: ConsoleMessage) => {
    const text = msg.text();
    if (msg.type() !== "error" && msg.type() !== "warning") return;
    if (HYDRATION_PATTERNS.some((p) => p.test(text))) issues.push(`[${msg.type()}] ${text}`);
    else errors.push(`[${msg.type()}] ${text}`);
  });
  page.on("pageerror", (err) => {
    if (HYDRATION_PATTERNS.some((p) => p.test(err.message))) issues.push(`[pageerror] ${err.message}`);
  });
  return { issues, errors };
}

test.describe("hydration", () => {
  test.describe.configure({ timeout: 420_000 });

  for (const route of ROUTES) {
    test(`${route.name} hydrates without mismatch`, async ({ page }) => {
      await signIn(page);
      const { issues, errors } = collectHydrationIssues(page);
      await gotoWithRetry(page, route.url);
      // Give React the load it needs to hydrate and report.
      await page.waitForLoadState("load");
      await page.waitForTimeout(3000);
      // Exercise the Base UI popups: these mount on first open and are the
      // components that generate the ids in the reported warnings.
      const triggers = [
        page.getByRole("combobox", { name: /Switch workspace|Select project|Project/ }).first(),
        page.getByRole("button", { name: /Open menu|Switch workspace|Account/ }).first(),
      ];
      for (const t of triggers) {
        if (await t.isVisible().catch(() => false)) {
          await t.click().catch(() => undefined);
          await page.waitForTimeout(600);
          await page.keyboard.press("Escape").catch(() => undefined);
          await page.waitForTimeout(300);
        }
      }
      console.log(`\n### ${route.name} hydration issues: ${issues.length}`);
      for (const i of issues) console.log(`  HYDRATION: ${i}`);
      if (errors.length) {
        console.log(`### ${route.name} other console errors: ${errors.length}`);
        for (const e of errors.slice(0, 8)) console.log(`  OTHER: ${e}`);
      }
      expect(issues, `hydration mismatches on ${route.name}`).toEqual([]);
    });
  }
});
