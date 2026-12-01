import { expect, test } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";

// Only the content area scrolls. Hidden helper texts (sr-only, positioned absolutely) or a tooltip below
// the rail must not make the page itself longer: that showed an empty grey area below the app.
test("the page itself does not scroll below the app", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  const path = await createWorkspace(page, `scroll@${uniqueDomain("scroll")}`, "Scroll");
  await page.goto(`${path}/p/MKT?done=1`);
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
    .toBeLessThanOrEqual(0);
  const main = page.locator("#main");
  expect(await main.evaluate((m) => m.scrollHeight > m.clientHeight)).toBe(true);
});
