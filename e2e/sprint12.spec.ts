// Sprint 12 (decisions 27.11.): "Hinzufügen zu" – a task in further lists of its space – and
// "Zusammenführen" – tasks merged into one, from the task menu and as a bulk action.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Seitenleiste" });
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });

test("a task added to a second list shows in both; merging from the menu and as a bulk action", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ria@${uniqueDomain("sprint12")}`, "Sprint12 GmbH");
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(sidebar(page).getByRole("button", { name: "Marketing aufklappen" }));
  await sidebar(page).getByRole("button", { name: "Marketing aufklappen" }).click();
  for (const name of ["Erste Liste", "Zweite Liste"]) {
    await sidebar(page).getByRole("button", { name: "Neue Liste" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Liste" });
    await dialog.getByRole("textbox", { name: "Name der Liste" }).fill(name);
    await dialog.getByRole("button", { name: "Anlegen" }).click();
    await expect(sidebar(page).getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }

  // MKT-1 lives in the first list and is added to the second.
  await page.goto(`${path}/p/MKT?t=MKT-1`);
  const task = page.getByRole("dialog");
  await waitForHydration(task.getByRole("combobox", { name: "Liste MKT-1" }));
  await Promise.all([ticketSaved(page), task.getByRole("combobox", { name: "Liste MKT-1" }).selectOption({ label: "Erste Liste" })]);
  await Promise.all([ticketSaved(page), task.getByRole("combobox", { name: "MKT-1 zu weiterer Liste hinzufügen" }).selectOption({ label: "Zweite Liste" })]);
  await expect(task.getByRole("button", { name: "MKT-1 aus Zweite Liste nehmen" })).toBeVisible();
  await task.getByRole("tab", { name: "Aktivität" }).click();
  await expect(task.getByText("auch in Liste: Zweite Liste")).toBeVisible();
  await page.keyboard.press("Escape");

  await sidebar(page).getByRole("link", { name: /Zweite Liste/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zweite Liste" })).toBeVisible();
  await expect(table(page).getByRole("button", { name: /^MKT-1 öffnen:/ })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: /Zweite Liste/ })).toContainText("1");
  await shot(page, "sprint12-also-in");

  // Merge MKT-2 into MKT-1 from the task menu.
  await page.goto(`${path}/p/MKT?t=MKT-1`);
  await waitForHydration(page.getByRole("dialog").getByRole("button", { name: "Weitere Aktionen für MKT-1" }));
  await page.getByRole("dialog").getByRole("button", { name: "Weitere Aktionen für MKT-1" }).click();
  await page.getByRole("menuitem", { name: "Zusammenführen …" }).click();
  const merge = page.getByRole("dialog", { name: "In MKT-1 zusammenführen" });
  await merge.getByRole("searchbox", { name: "Aufgabe suchen …" }).fill("MKT-2");
  await merge.getByRole("checkbox").first().check();
  await merge.getByRole("button", { name: "1 Aufgabe zusammenführen" }).click();
  await expect(page.getByText("1 Aufgabe in MKT-1 zusammengeführt.")).toBeVisible();
  await page.getByRole("dialog").getByRole("tab", { name: "Aktivität" }).click();
  await expect(page.getByRole("dialog").getByText(/hat MKT-2 in diese Aufgabe zusammengeführt/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto(`${path}/p/MKT?group=none`);
  await expect(table(page).getByRole("button", { name: /^MKT-2 öffnen:/ })).toHaveCount(0);

  // Bulk: MKT-4 into MKT-3.
  await waitForHydration(table(page).getByRole("checkbox", { name: "MKT-3 auswählen" }));
  await table(page).getByRole("checkbox", { name: "MKT-3 auswählen" }).check();
  await table(page).getByRole("checkbox", { name: "MKT-4 auswählen" }).check();
  const bar = page.getByRole("region", { name: "Sammel-Aktionen" });
  await bar.getByRole("button", { name: "Zusammenführen" }).click();
  await bar.getByRole("radio", { name: /MKT-3/ }).check();
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.ok()), bar.getByRole("button", { name: "Zusammenführen" }).last().click()]);
  await expect(table(page).getByRole("button", { name: /^MKT-4 öffnen:/ })).toHaveCount(0);
  await expect(table(page).getByRole("button", { name: /^MKT-3 öffnen:/ })).toBeVisible();
});
