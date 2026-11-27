// Custom fields (ADR 017): admin defines them in the settings, members fill them in the task, the
// list shows, filters and sorts by them.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });
const row = (page: Page, key: string) => table(page).locator("tr", { has: page.getByRole("button", { name: new RegExp(`^${key} öffnen:`) }) });

test("custom fields: create in settings, fill in the task, list column, filter and sort", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `lea@${uniqueDomain("fields")}`, "fields GmbH");

  // Settings → Felder: a dropdown for all spaces and a number with unit.
  await page.goto(`${path}/settings/fields`);
  await expect(page.getByRole("heading", { name: "Benutzerdefinierte Felder", level: 1 })).toBeVisible();
  const form = page.getByRole("region", { name: "Neues Feld" });
  await waitForHydration(form.getByRole("button", { name: "Feld anlegen" }));
  await form.getByRole("textbox", { name: "Name des Feldes" }).fill("Monat");
  await form.getByRole("combobox", { name: "Feldtyp" }).selectOption("select");
  await form.getByRole("textbox", { name: "Optionen" }).fill("Januar\nFebruar\nMärz");
  await form.getByRole("button", { name: "Feld anlegen" }).click();
  await expect(page.getByText("„Monat“ ist angelegt.")).toBeVisible();

  await form.getByRole("textbox", { name: "Name des Feldes" }).fill("UVP");
  await form.getByRole("combobox", { name: "Feldtyp" }).selectOption("number");
  await form.getByRole("textbox", { name: "Einheit" }).fill("€");
  await form.getByRole("button", { name: "Feld anlegen" }).click();
  await expect(page.getByText("„UVP“ ist angelegt.")).toBeVisible();
  // The same name twice is refused.
  await form.getByRole("textbox", { name: "Name des Feldes" }).fill("monat");
  await form.getByRole("combobox", { name: "Feldtyp" }).selectOption("text");
  await form.getByRole("button", { name: "Feld anlegen" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Ein Feld mit diesem Namen gibt es schon." })).toBeVisible();
  await shot(page, "fields-settings");

  // The task: set month and price.
  await page.goto(`${path}/p/MKT?view=list`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  await row(page, "MKT-2").getByRole("button", { name: / öffnen: / }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("Benutzerdefinierte Felder")).toBeVisible();
  // Only filled fields are listed; "+ Feld hinzufügen" brings in the others.
  await expect(detail.getByRole("combobox", { name: "Monat von MKT-2" })).toHaveCount(0);
  const addField = detail.getByRole("combobox", { name: "Benutzerdefiniertes Feld hinzufügen" });
  await addField.selectOption({ label: "Monat" });
  await Promise.all([ticketSaved(page), detail.getByRole("combobox", { name: "Monat von MKT-2" }).selectOption({ label: "März" })]);
  await addField.selectOption({ label: "UVP" });
  const uvp = detail.getByRole("textbox", { name: "UVP von MKT-2" });
  await uvp.fill("3,49");
  await Promise.all([ticketSaved(page), uvp.press("Enter")]);
  await detail.getByRole("tab", { name: "Aktivität" }).click();
  await expect(detail.getByText("hat „Monat“ auf „März“ gesetzt")).toBeVisible();
  await shot(page, "fields-task");
  await page.keyboard.press("Escape");

  // A second task in January.
  await row(page, "MKT-3").getByRole("button", { name: / öffnen: / }).click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Benutzerdefiniertes Feld hinzufügen" }).selectOption({ label: "Monat" });
  await Promise.all([ticketSaved(page), page.getByRole("dialog").getByRole("combobox", { name: "Monat von MKT-3" }).selectOption({ label: "Januar" })]);
  await page.keyboard.press("Escape");

  // List: show the month column, sort by month, filter by March.
  await page.locator("summary", { hasText: "Spalten" }).click();
  // The column module may still load: click, then wait for the new state.
  await page.getByRole("checkbox", { name: "Monat" }).click();
  await expect(page.getByRole("checkbox", { name: "Monat" })).toBeChecked();
  await expect(table(page).getByRole("columnheader", { name: "Monat" })).toBeVisible();
  await expect(row(page, "MKT-2")).toContainText("März");
  await page.getByRole("combobox", { name: /Sortieren/ }).selectOption({ label: "Feld: Monat" });
  await expect(page).toHaveURL(/sort=f\./);

  await page.locator('button[aria-controls="ticket-filters"]').click();
  await page.getByRole("combobox", { name: "Nach Feld filtern" }).selectOption({ label: "März" });
  await expect(page).toHaveURL(/cf=/);
  await expect(row(page, "MKT-2")).toBeVisible();
  await expect(row(page, "MKT-3")).toHaveCount(0);
  await shot(page, "fields-list");
  await page.getByRole("button", { name: "Filter Monat: März entfernen" }).click();
  await expect(row(page, "MKT-3")).toBeVisible();
});
