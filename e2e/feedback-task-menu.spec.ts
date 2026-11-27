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

test("formatting toolbar: description and comment get bold, strike-through and a heading", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `eva@${uniqueDomain("format")}`, "Format GmbH");
  await page.goto(`${path}/p/MKT?t=MKT-2`);
  const task = page.getByRole("dialog");
  await waitForHydration(task.getByRole("button", { name: /Beschreibung/ }).first());
  await task.getByRole("button", { name: /Beschreibung/ }).first().click();
  const description = task.getByRole("textbox", { name: "Beschreibung" });
  await description.fill("Wichtig");
  await description.press("ControlOrMeta+a");
  // The toolbar keeps the field open and the selection in place.
  await task.getByRole("toolbar", { name: "Formatierung" }).first().getByRole("button", { name: /^Fett/ }).click();
  await expect(description).toHaveValue("**Wichtig**");
  // To the end of the text ("End" does not move the caret in a macOS text field).
  const toEnd = (el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length);
  await description.evaluate(toEnd);
  await description.press("Enter");
  await description.pressSequentially("Plan");
  await task.getByRole("toolbar", { name: "Formatierung" }).first().getByRole("button", { name: "Überschrift" }).click();
  await expect(description).toHaveValue("**Wichtig**\n## Plan");
  await description.blur();
  await expect(task.locator("strong", { hasText: "Wichtig" })).toBeVisible();
  await expect(task.getByRole("heading", { name: "Plan" })).toBeVisible();
  await shot(page, "format-description");

  // A comment with Ctrl/⌘ + B and the strike-through button.
  const comment = task.getByRole("combobox", { name: /Kommentar/ });
  await comment.fill("alt");
  await comment.press("ControlOrMeta+a");
  await task.getByRole("toolbar", { name: "Formatierung" }).last().getByRole("button", { name: "Durchgestrichen" }).click();
  await expect(comment).toHaveValue("~~alt~~");
  await comment.evaluate(toEnd);
  await comment.pressSequentially(" neu");
  await comment.press("ControlOrMeta+Enter");
  await expect(task.locator("del", { hasText: "alt" })).toBeVisible();
});

test("milestone type and a due time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `max@${uniqueDomain("milestone")}`, "Milestone GmbH");
  await page.goto(`${path}/p/MKT?t=MKT-2`);
  const task = page.getByRole("dialog");
  const type = task.getByLabel("Typ", { exact: true });
  await waitForHydration(type);
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), type.selectOption({ label: "Meilenstein" })]);
  await expect(task.getByText("Meilenstein").first()).toBeVisible();

  // A due date, then a time of day; the list shows both.
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), task.getByLabel("Fälligkeit von MKT-2").fill("2026-12-24")]);
  const time = task.getByLabel("Uhrzeit von MKT-2");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), time.fill("14:30")]);
  await task.getByRole("tab", { name: "Aktivität" }).click();
  await expect(task.getByText("hat die Uhrzeit der Fälligkeit auf 14:30 Uhr gesetzt")).toBeVisible();
  await page.keyboard.press("Escape");
  const row = page.locator("tr", { has: page.getByRole("button", { name: /^MKT-2 öffnen:/ }) });
  await expect(row).toContainText("14:30");
  await expect(row.getByText("Typ: Meilenstein")).toBeAttached();
  await shot(page, "milestone-time");
});
