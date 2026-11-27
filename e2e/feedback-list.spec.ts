// Feedback 2026-11-27 (Sprint 11a): ID column off by default, column search, done count per group,
// checklist ticked in the list, bulk bar always in view, description right under the title.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });

test("list: ID column, column search, hidden done count, checklist, bulk bar, description on top", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const path = await createWorkspace(page, `kim@${uniqueDomain("feedback")}`, "Feedback GmbH");
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));

  // The ID column is off; "Spalten" (with search) switches it on.
  await expect(table(page).getByRole("columnheader", { name: "ID" })).toHaveCount(0);
  await page.locator("summary", { hasText: "Spalten" }).click();
  const search = page.getByRole("searchbox", { name: "Spalten suchen …" });
  await search.fill("prio");
  await expect(page.getByRole("checkbox", { name: "Priorität" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Status" })).toHaveCount(0);
  await search.fill("");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.getByRole("checkbox", { name: "ID" }).check()]);
  await expect(table(page).getByRole("columnheader", { name: "ID" })).toBeVisible();
  await page.reload();
  await expect(table(page).getByRole("columnheader", { name: "ID" })).toBeVisible();

  // One task done: the "Erledigt" group says how many are hidden instead of a bare 0.
  await waitForHydration(page.getByRole("button", { name: /^Status von MKT-3/ }));
  await page.getByRole("button", { name: /^Status von MKT-3/ }).click();
  await Promise.all([ticketSaved(page), page.getByRole("menuitem", { name: "Erledigt" }).click()]);
  const reveal = table(page).getByRole("button", { name: "1 ausgeblendet · anzeigen" });
  await expect(reveal).toBeVisible();
  await reveal.click();
  await expect(page).toHaveURL(/done=1/);
  await expect(table(page).getByRole("button", { name: /^MKT-3 öffnen:/ })).toBeVisible();

  // Checklist items can be ticked right in the list (MKT-3 is the tutorial task with a checklist).
  // URL-driven switch: click, then wait for the new state (check() expects it at once).
  await page.getByRole("checkbox", { name: "Checklisten anzeigen" }).click();
  await expect(page.getByRole("checkbox", { name: "Checklisten anzeigen" })).toBeChecked();
  const items = table(page).getByRole("list", { name: /Checkliste von MKT-3/ });
  const first = items.getByRole("checkbox").first();
  await expect(first).not.toBeChecked();
  // Optimistic, but applied after the query is cancelled: click, then wait for the state.
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), first.click()]);
  await expect(first).toBeChecked();
  await shot(page, "list-checklist");

  // The bulk bar stays in view while the list scrolls.
  await table(page).getByRole("checkbox", { name: /MKT-1 auswählen/ }).check();
  const bar = page.getByRole("region", { name: /Sammel/ });
  await expect(bar).toBeInViewport();
  await page.locator("#main").evaluate((m) => m.scrollTo(0, 0));
  await expect(bar).toBeInViewport();
  await bar.getByRole("button", { name: "Auswahl aufheben" }).click();

  // The task window: description right under the title, above "Status".
  await page.getByRole("button", { name: /^MKT-1 öffnen:/ }).click();
  const dialog = page.getByRole("dialog");
  const title = await dialog.getByRole("textbox", { name: "Titel" }).boundingBox();
  const description = await dialog.getByRole("button", { name: /Beschreibung/ }).first().boundingBox();
  const status = await dialog.getByRole("button", { name: /^Status von MKT-1/ }).boundingBox();
  expect(title!.y).toBeLessThan(description!.y);
  expect(description!.y).toBeLessThan(status!.y);
  await expect(dialog.getByText("Timing", { exact: true })).toHaveCount(0);
});
