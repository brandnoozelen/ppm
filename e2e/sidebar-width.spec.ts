// The sidebar is resized at its edge (mouse or arrow keys); the width is saved per person.
import { expect, test } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

test("sidebar: drag the edge, width stays after reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `sb@${uniqueDomain("sidebar")}`, "Breite AG");
  await page.goto(path);
  const sidebar = page.getByRole("complementary", { name: "Seitenleiste" });
  const handle = page.getByRole("separator", { name: "Breite der Seitenleiste ändern" });
  await waitForHydration(handle);
  const before = (await sidebar.boundingBox())!.width;

  const box = (await handle.boundingBox())!;
  const y = box.y + box.height / 2;
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST"),
    (async () => {
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 100, y, { steps: 5 });
      await page.mouse.move(box.x + 160, y, { steps: 5 });
      await page.mouse.up();
    })(),
  ]);
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeGreaterThan(before + 120);
  const dragged = Number(await handle.getAttribute("aria-valuenow"));

  // By keyboard: one step narrower.
  await handle.focus();
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.keyboard.press("ArrowLeft")]);
  await expect(handle).toHaveAttribute("aria-valuenow", String(dragged - 40));

  await page.reload();
  await expect(page.getByRole("separator", { name: "Breite der Seitenleiste ändern" })).toHaveAttribute("aria-valuenow", String(dragged - 40));
});
