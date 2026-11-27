// Timings and folder templates (ADR 022): a task hangs on a key date with a rule, a folder becomes a
// template, "Ordner aus Vorlage" computes the dates from the key dates, and moving a key date asks
// whether the tasks hanging on it move along.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

async function newList(page: Page, folder: string, name: string) {
  const sidebar = page.getByRole("complementary", { name: "Seitenleiste" });
  await sidebar.getByRole("button", { name: `Aktionen für Ordner ${folder}` }).click();
  await page.getByRole("menuitem", { name: "Neue Liste im Ordner" }).click();
  const dialog = page.getByRole("dialog", { name: "Neue Liste" });
  await dialog.getByRole("textbox", { name: "Name der Liste" }).fill(name);
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function addTask(page: Page, title: string) {
  const quickAdd = page.getByRole("textbox", { name: /Neue Aufgabe/ });
  await waitForHydration(quickAdd);
  await quickAdd.fill(title);
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/tickets")), quickAdd.press("Enter")]);
  await expect(page.getByRole("table", { name: /Aufgaben in/ }).getByText(title)).toBeVisible();
}

async function openTask(page: Page, title: string) {
  const table = page.getByRole("table", { name: /Aufgaben in/ });
  await table.locator("tr", { has: page.getByText(title, { exact: true }) }).getByRole("button", { name: / öffnen: / }).click();
  return page.getByRole("dialog");
}

test("timing and folder templates: key date, template copy with computed dates, move along", async ({ page }) => {
  // Long flow (two folders, template copy, two moves): close to the 60 s default on a slow CI runner.
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `tim@${uniqueDomain("timing")}`, "timing GmbH");
  await page.goto(`${path}/p/MKT?view=list`);
  const sidebar = page.getByRole("complementary", { name: "Seitenleiste" });

  // The template folder: a "Timings" list with the key date, a work list with a task hanging on it.
  await waitForHydration(sidebar.getByRole("button", { name: "Marketing aufklappen" }));
  await sidebar.getByRole("button", { name: "Marketing aufklappen" }).click();
  await sidebar.getByRole("button", { name: "Neuer Ordner" }).click();
  const folderDialog = page.getByRole("dialog", { name: "Neuer Ordner" });
  await folderDialog.getByRole("textbox", { name: "Name des Ordners" }).fill("Box Vorlage");
  await folderDialog.getByRole("button", { name: "Anlegen" }).click();
  await newList(page, "Box Vorlage", "Timings");
  await addTask(page, "Hauptversand");
  await newList(page, "Box Vorlage", "Vermarktung");
  await addTask(page, "Shooting");

  // "Timing" only shows in template folders (feedback 2026-11-27): not yet here.
  let detail = await openTask(page, "Shooting");
  await expect(detail.getByRole("combobox", { name: /^Stichtag von / })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Mark the folder as a template; now the task can hang on the key date.
  await sidebar.getByRole("button", { name: "Aktionen für Ordner Box Vorlage" }).click();
  await page.getByRole("menuitem", { name: "Als Vorlage markieren" }).click();
  await expect(sidebar.getByRole("button", { name: /Box Vorlage/ }).getByText("Vorlage", { exact: true })).toBeVisible();
  detail = await openTask(page, "Shooting");
  await Promise.all([ticketSaved(page), detail.getByRole("combobox", { name: /^Stichtag von / }).selectOption({ label: "Hauptversand · Timings" })]);
  const rule = detail.getByRole("textbox", { name: /^Timing-Regel von / });
  await rule.fill("2 Tage nach HV");
  await Promise.all([ticketSaved(page), rule.press("Enter")]);
  await expect(detail.getByText("Der Stichtag hat noch kein Datum")).toBeVisible();
  await page.keyboard.press("Escape");

  // Folder from the template: the key date gives the task's date (Wed 13.01. + 2 = Fri 15.01.).
  await sidebar.getByRole("button", { name: "Aktionen für Marketing" }).click();
  await page.getByRole("menuitem", { name: "Ordner aus Vorlage …" }).click();
  const dialog = page.getByRole("dialog", { name: "Ordner aus Vorlage" });
  await dialog.getByRole("textbox", { name: "Name des neuen Ordners" }).fill("Box Januar 2027");
  await dialog.getByRole("button", { name: "Weiter" }).click();
  await dialog.getByLabel("Hauptversand", { exact: true }).fill("2027-01-13");
  await expect(dialog.getByRole("textbox", { name: "Fälligkeit von „Shooting“" })).toHaveValue("2027-01-15");
  await expect(dialog.getByText("2 von 2 Aufgaben werden angelegt.")).toBeVisible();
  await shot(page, "template-dialog");
  await dialog.getByRole("button", { name: "Ordner anlegen" }).click();
  await expect(page.getByText("Ordner „Box Januar 2027“ mit 2 Aufgaben angelegt.")).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Box Januar 2027", exact: true })).toBeVisible();

  // Moving the copied key date asks; the task follows its rule (Wed 20.01. + 2 = Fri 22.01.).
  // The folder's own list item (the space's item contains both folders).
  const copy = sidebar.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Box Januar 2027", exact: true }) }).last();
  await copy.getByRole("link", { name: /Timings/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Timings" })).toBeVisible();
  detail = await openTask(page, "Hauptversand");
  await expect(detail.getByText("Stichtag für 1 Aufgabe")).toBeVisible();
  const due = detail.getByRole("textbox", { name: /^Fälligkeit von / });
  await expect(due).toHaveValue("2027-01-13");
  await Promise.all([ticketSaved(page), due.fill("2027-01-20")]);
  await expect(page.getByText("1 Aufgabe hängt an diesem Stichtag. Mitverschieben?")).toBeVisible();
  await page.getByRole("button", { name: "Mitverschieben" }).click();
  await expect(page.getByText("1 Aufgabe verschoben.")).toBeVisible();
  await page.keyboard.press("Escape");
  await copy.getByRole("link", { name: /Vermarktung/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vermarktung" })).toBeVisible();
  detail = await openTask(page, "Shooting");
  await expect(detail.getByRole("textbox", { name: /^Fälligkeit von / })).toHaveValue("2027-01-22");
  await expect(detail.getByText(/ergibt .*22\.01\.2027/)).toBeVisible();
  await shot(page, "timing-moved");
});
