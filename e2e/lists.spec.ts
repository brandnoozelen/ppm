// Folders and lists inside a space (ADR 018): created in the sidebar like in ClickUp, a list shows
// its tasks, new tasks land in it, a task moves to another list, deleting keeps the tasks.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("folders and lists: create in the sidebar, add a task to a list, move it, delete the list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `lea@${uniqueDomain("lists")}`, "lists GmbH");
  await page.goto(`${path}/p/MKT?view=list`);
  const sidebar = page.getByRole("complementary", { name: "Seitenleiste" });

  // Open the space in the sidebar and add a folder.
  await waitForHydration(sidebar.getByRole("button", { name: "Marketing aufklappen" }));
  await sidebar.getByRole("button", { name: "Marketing aufklappen" }).click();
  await expect(sidebar.getByText("Noch keine Ordner oder Listen.")).toBeVisible();
  await sidebar.getByRole("button", { name: "Neuer Ordner" }).click();
  let dialog = page.getByRole("dialog", { name: "Neuer Ordner" });
  await dialog.getByRole("textbox", { name: "Name des Ordners" }).fill("Boxen 2026");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(sidebar.getByRole("button", { name: "Boxen 2026", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect(sidebar.getByText("Noch keine Listen.")).toBeVisible();

  // A list in the folder: opens right away, with the path in the header.
  await sidebar.getByRole("button", { name: "Aktionen für Ordner Boxen 2026" }).click();
  await page.getByRole("menuitem", { name: "Neue Liste im Ordner" }).click();
  dialog = page.getByRole("dialog", { name: "Neue Liste" });
  await dialog.getByRole("textbox", { name: "Name der Liste" }).fill("März");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(page).toHaveURL(/\?list=/);
  await expect(page.getByRole("heading", { level: 1, name: "März" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Boxen 2026")).toBeVisible();
  await expect(page.getByText("Noch keine Aufgaben.", { exact: false })).toBeVisible();

  // A task created here belongs to the list.
  const quickAdd = page.getByRole("textbox", { name: /Neue Aufgabe/ });
  await waitForHydration(quickAdd);
  await quickAdd.fill("Box März planen");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/tickets")), quickAdd.press("Enter")]);
  const table = page.getByRole("table", { name: /Aufgaben in/ });
  await expect(table.getByText("Box März planen")).toBeVisible();
  await expect(sidebar.getByRole("link", { name: /März/ })).toContainText("1");
  await shot(page, "lists-list");

  // The whole space still shows every task; the task's "Liste" moves it out of the list.
  await page.getByRole("main").getByRole("link", { name: "Marketing" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Marketing" })).toBeVisible();
  await table.locator("tr", { has: page.getByText("Box März planen") }).getByRole("button", { name: / öffnen: / }).click();
  const detail = page.getByRole("dialog");
  const listSelect = detail.getByRole("combobox", { name: /^Liste / });
  await expect(listSelect).toHaveValue(/.+/);
  await Promise.all([ticketSaved(page), listSelect.selectOption({ label: "Direkt im Space" })]);
  await detail.getByRole("tab", { name: "Aktivität" }).click();
  await expect(detail.getByText("hat die Aufgabe direkt in den Space verschoben")).toBeVisible();
  await Promise.all([ticketSaved(page), listSelect.selectOption({ label: "März" })]);
  await expect(detail.getByText("hat die Aufgabe in die Liste „März“ verschoben")).toBeVisible();
  await page.keyboard.press("Escape");

  // Deleting the list keeps the task, directly in the space.
  await sidebar.getByRole("button", { name: "Aktionen für Liste März" }).click();
  await page.getByRole("menuitem", { name: "Liste löschen" }).click();
  await page.getByRole("dialog", { name: "Liste löschen" }).getByRole("button", { name: "Liste löschen" }).click();
  await expect(page.getByText("Liste „März“ gelöscht.")).toBeVisible();
  await expect(sidebar.getByRole("link", { name: /März/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("table", { name: /Aufgaben in/ }).getByText("Box März planen")).toBeVisible();

  // The change log (ADR 019) shows who did it: folder, list, task – filterable, as CSV.
  await page.goto(`${path}/settings/changes`);
  await expect(page.getByRole("heading", { level: 1, name: "Änderungsprotokoll" })).toBeVisible();
  const log = page.getByRole("table", { name: "Änderungsprotokoll" });
  await expect(log.getByRole("row").filter({ hasText: "Boxen 2026 / März" }).filter({ hasText: "hat gelöscht" })).toBeVisible();
  await expect(log.getByRole("row").filter({ hasText: "Box März planen" }).filter({ hasText: "hat die Aufgabe in die Liste „März“ verschoben" })).toBeVisible();
  await expect(log.getByRole("row").filter({ hasText: "Boxen 2026" }).filter({ hasText: "hat angelegt" }).first()).toBeVisible();
  await page.getByRole("combobox", { name: "Space" }).selectOption({ label: "Marketing" });
  await page.getByRole("button", { name: "Anzeigen" }).click();
  await expect(page).toHaveURL(/space=/);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Als CSV herunterladen" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^aenderungsprotokoll-.*\.csv$/);
  await shot(page, "changes");
});
