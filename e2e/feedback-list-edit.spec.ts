// Feedback 2026-11-27 (Sprint 11b): custom fields and the title are edited right in the list; number
// columns show their sum under each group.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });

test("list: edit fields and title in place, sum of a number column", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `nora@${uniqueDomain("listedit")}`, "Listedit GmbH");

  await page.goto(`${path}/settings/fields`);
  const form = page.getByRole("region", { name: "Neues Feld" });
  await waitForHydration(form.getByRole("button", { name: "Feld anlegen" }));
  await form.getByRole("textbox", { name: "Name des Feldes" }).fill("Budget");
  await form.getByRole("combobox", { name: "Feldtyp" }).selectOption("number");
  await form.getByRole("textbox", { name: "Einheit" }).fill("€");
  await form.getByRole("button", { name: "Feld anlegen" }).click();
  await expect(page.getByText("„Budget“ ist angelegt.")).toBeVisible();

  await page.goto(`${path}/p/MKT?group=none`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  await page.locator("summary", { hasText: "Spalten" }).click();
  // The column module may still load: click, then wait for the new state.
  await page.getByRole("checkbox", { name: "Budget" }).click();
  await expect(page.getByRole("checkbox", { name: "Budget" })).toBeChecked();
  await page.locator("summary", { hasText: "Spalten" }).click();
  await expect(table(page).getByRole("columnheader", { name: "Budget" })).toBeVisible();

  // A number cell: click, type, Enter saves; Escape leaves the cell.
  for (const [key, value] of [["MKT-1", "10,5"], ["MKT-2", "4,5"]] as const) {
    await table(page).getByRole("button", { name: `Budget von ${key}: leer – bearbeiten` }).click();
    const input = table(page).getByRole("textbox", { name: `Budget ${key}` });
    await input.fill(value);
    await Promise.all([ticketSaved(page), input.press("Enter")]);
    await input.press("Escape");
    await expect(input).toHaveCount(0);
  }
  await expect(table(page).getByRole("button", { name: "Budget von MKT-1: 10,5 € – bearbeiten" })).toBeVisible();
  await expect(table(page).getByRole("cell", { name: "Summe Budget: 15 €" })).toBeVisible();
  await shot(page, "list-edit-sum");

  // The title: the pencil turns it into a text box; Enter saves, Escape keeps the old one.
  await table(page).getByRole("button", { name: "Titel von MKT-1 umbenennen" }).click();
  const title = table(page).getByRole("textbox", { name: "Titel von MKT-1" });
  await title.fill("Neuer Titel aus der Liste");
  await Promise.all([ticketSaved(page), title.press("Enter")]);
  await expect(table(page).getByRole("button", { name: "MKT-1 öffnen: Neuer Titel aus der Liste" })).toBeVisible();

  const before = await table(page).getByRole("button", { name: /^MKT-2 öffnen:/ }).getAttribute("aria-label");
  await table(page).getByRole("button", { name: "Titel von MKT-2 umbenennen" }).click();
  await table(page).getByRole("textbox", { name: "Titel von MKT-2" }).fill("Verworfen");
  await table(page).getByRole("textbox", { name: "Titel von MKT-2" }).press("Escape");
  await expect(table(page).getByRole("button", { name: before! })).toBeVisible();

  // Everything is stored.
  await page.reload();
  await expect(table(page).getByRole("button", { name: "MKT-1 öffnen: Neuer Titel aus der Liste" })).toBeVisible();
  await expect(table(page).getByRole("cell", { name: "Summe Budget: 15 €" })).toBeVisible();
});
