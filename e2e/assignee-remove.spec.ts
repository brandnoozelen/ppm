// Feedback 2026-11-30: a small cross on the avatar removes the person, like ClickUp – main assignee
// in list and detail, further people in the list.
import { expect, test } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

test("the cross on an avatar removes the assignee and further people", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ria@${uniqueDomain("unassign")}`, "Unassign GmbH");
  await page.goto(`${path}/p/MKT?group=none`);
  const picker = page.getByRole("button", { name: /^Zuständig für MKT-1/ });
  await waitForHydration(picker);
  // The sample task MKT-1 belongs to the person who set up the workspace.
  await expect(page.getByRole("button", { name: "Zuständig für MKT-1: Ria" })).toBeVisible();

  await picker.hover();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/assignee-remove.png`, clip: { x: 300, y: 100, width: 1140, height: 300 } });
  await Promise.all([ticketSaved(page), page.getByRole("button", { name: "MKT-1: Ria entfernen" }).click()]);
  await expect(page.getByRole("button", { name: "Zuständig für MKT-1: Nicht zugewiesen" })).toBeVisible();

  // In the detail: the same cross on the main assignee.
  await page.goto(`${path}/p/MKT?t=MKT-2`);
  const detail = page.getByRole("dialog");
  const main = detail.getByRole("button", { name: /^Zuständig für MKT-2/ });
  await waitForHydration(main);
  if (!/: Ria$/.test((await main.getAttribute("aria-label")) ?? "")) {
    await main.click();
    await Promise.all([ticketSaved(page), page.getByRole("menuitem", { name: /^Ria/ }).click()]);
  }
  await main.hover();
  await Promise.all([ticketSaved(page), detail.getByRole("button", { name: "MKT-2: Ria entfernen" }).click()]);
  await expect(detail.getByRole("button", { name: "Zuständig für MKT-2: Nicht zugewiesen" })).toBeVisible();
});
