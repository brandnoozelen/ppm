// Feedback 2026-11-27 (Sprint 11d): "…" in the task window – duplicate, move to another space, delete.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Seitenleiste" });
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });

test("task menu: duplicate, move to another space with its subtask, delete", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ute@${uniqueDomain("taskmenu")}`, "Taskmenu GmbH");

  // A second space to move into.
  await waitForHydration(sidebar(page).getByRole("button", { name: "Neuer Space" }));
  await sidebar(page).getByRole("button", { name: "Neuer Space" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuer Space" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Vertrieb");
  await dialog.getByRole("textbox", { name: "Kürzel" }).fill("VT");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Vertrieb" })).toBeVisible();

  await page.goto(`${path}/p/MKT?group=none`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  const title1 = (await table(page).getByRole("button", { name: /^MKT-1 öffnen:/ }).getAttribute("aria-label"))!.replace(/^MKT-1 öffnen: /, "");

  // A subtask under MKT-1 (MKT-6), so the move takes one along.
  await table(page).getByRole("button", { name: "Unteraufgabe zu MKT-1 hinzufügen" }).click();
  const sub = table(page).getByRole("textbox", { name: /Neue Unteraufgabe in MKT-1/ });
  await sub.fill("Mitnehmen");
  await sub.press("Enter");
  await expect(table(page).getByRole("button", { name: "MKT-6 öffnen: Mitnehmen" })).toBeVisible();
  await sub.press("Escape");

  // Duplicate: the copy opens right away.
  await table(page).getByRole("button", { name: /^MKT-1 öffnen:/ }).click();
  const task = page.getByRole("dialog");
  await waitForHydration(task.getByRole("button", { name: "Weitere Aktionen für MKT-1" }));
  await task.getByRole("button", { name: "Weitere Aktionen für MKT-1" }).click();
  await page.getByRole("menuitem", { name: "Duplizieren" }).click();
  await expect(page.getByText("Kopie MKT-7 angelegt.")).toBeVisible();
  await expect(page).toHaveURL(/t=MKT-7/);
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Titel" })).toHaveValue(title1);

  // Delete the copy (asks first).
  await page.getByRole("dialog").getByRole("button", { name: "Weitere Aktionen für MKT-7" }).click();
  await page.getByRole("menuitem", { name: "Löschen" }).click();
  const confirm = page.getByRole("dialog", { name: "MKT-7 löschen?" });
  await confirm.getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByText("MKT-7 gelöscht.")).toBeVisible();
  await expect(table(page).getByRole("button", { name: /^MKT-7 öffnen:/ })).toHaveCount(0);

  // Move MKT-1 with its subtask to "Vertrieb": new keys VT-1 and VT-2.
  await table(page).getByRole("button", { name: /^MKT-1 öffnen:/ }).click();
  await waitForHydration(page.getByRole("dialog").getByRole("button", { name: "Weitere Aktionen für MKT-1" }));
  await page.getByRole("dialog").getByRole("button", { name: "Weitere Aktionen für MKT-1" }).click();
  await page.getByRole("menuitem", { name: "In anderen Space verschieben …" }).click();
  const move = page.getByRole("dialog", { name: "MKT-1 verschieben" });
  await move.getByRole("combobox", { name: "Space" }).selectOption({ label: "Vertrieb" });
  await shot(page, "task-menu-move");
  await move.getByRole("button", { name: "Verschieben" }).click();
  await expect(page.getByText("MKT-1 ist jetzt VT-1.")).toBeVisible();
  await expect(table(page).getByRole("button", { name: /^MKT-1 öffnen:/ })).toHaveCount(0);
  await expect(table(page).getByRole("button", { name: /^MKT-6 öffnen:/ })).toHaveCount(0);

  await page.getByRole("status").filter({ hasText: "MKT-1 ist jetzt VT-1." }).getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(page).toHaveURL(/\/p\/VT\?t=VT-1/);
  const moved = page.getByRole("dialog");
  await expect(moved.getByRole("textbox", { name: "Titel" })).toHaveValue(title1);
  await moved.getByRole("tab", { name: "Aktivität" }).click();
  await expect(moved.getByText("hat die Aufgabe in einen anderen Space verschoben (MKT-1 → VT-1)")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "VT-2 öffnen: Mitnehmen" }).or(page.getByRole("button", { name: "1 Unteraufgabe von VT-1" }))).toBeVisible();
});
