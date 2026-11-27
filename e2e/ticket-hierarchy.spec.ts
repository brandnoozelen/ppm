import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const detail = (page: Page) => page.getByRole("dialog");

// Feedback 2026-11-27: only "Aufgabe" and "Unteraufgabe" are offered (epics/stories stay valid but are
// not offered). The onboarding workspace starts with MKT-1 … MKT-5, so new tickets count from MKT-6.
test("hierarchy: task → subtasks, checklist item becomes a subtask, a task becomes a subtask", async ({ page }) => {
  const path = await createWorkspace(page, `lea.becker@${uniqueDomain("hierarchy")}`, "Hierarchie GmbH");
  await page.goto(`${path}/p/MKT`);
  const quickAdd = page.getByRole("textbox", { name: "Neue Aufgabe – Titel eingeben und Enter drücken" });
  await waitForHydration(quickAdd);
  await expect(page.getByLabel("Typ für neue Aufgaben")).toHaveCount(0);

  // 1. A task via the quick add.
  await quickAdd.fill("Launch vorbereiten");
  await quickAdd.press("Enter");
  const taskRow = page.locator("[data-ticket-row]", { hasText: "Launch vorbereiten" });
  await expect(taskRow.getByRole("button", { name: /^MKT-6 öffnen:/ })).toBeVisible();
  await taskRow.getByRole("button", { name: "MKT-6 öffnen: Launch vorbereiten" }).click();
  const type = detail(page).getByLabel("Typ", { exact: true });
  await expect(type).toHaveValue("task");
  await expect(type.locator("option")).toHaveText(["Aufgabe", "Unteraufgabe", "Meilenstein"]);

  // 2. A subtask under it; the subtask links back to its parent at the top.
  const subtasks = detail(page).getByRole("region", { name: "Unteraufgaben" });
  await subtasks.getByRole("textbox", { name: "Unteraufgabe anlegen" }).fill("Texte schreiben");
  await subtasks.getByRole("textbox", { name: "Unteraufgabe anlegen" }).press("Enter");
  await expect(subtasks.getByRole("button", { name: "MKT-7 öffnen: Texte schreiben" })).toBeVisible();
  await subtasks.getByRole("button", { name: "MKT-7 öffnen: Texte schreiben" }).click();
  await expect(type).toHaveValue("subtask");
  const backToParent = detail(page).getByRole("button", { name: "Übergeordnete Aufgabe MKT-6 öffnen: Launch vorbereiten" });
  await expect(backToParent).toBeVisible();
  await backToParent.click();
  await expect(type).toHaveValue("task");

  // 3. Checklist item → subtask ticket.
  const checklistInput = detail(page).getByRole("textbox", { name: "Punkt zur Checkliste hinzufügen" });
  await checklistInput.fill("Bilder auswählen");
  await checklistInput.press("Enter");
  await expect(detail(page).getByRole("checkbox", { name: "Bilder auswählen erledigt" })).toBeVisible();
  await detail(page).getByRole("button", { name: "„Bilder auswählen“ in Unteraufgabe umwandeln" }).click();
  await expect(subtasks.getByRole("button", { name: "MKT-8 öffnen: Bilder auswählen" })).toBeVisible();
  await expect(detail(page).getByRole("checkbox", { name: "Bilder auswählen erledigt" })).toHaveCount(0);
  await expect(subtasks.getByText("0 von 2 erledigt")).toBeVisible();
  await detail(page).getByRole("tab", { name: "Aktivität" }).click();
  await expect(detail(page).getByText("hat „Bilder auswählen“ in die Unteraufgabe MKT-8 umgewandelt")).toBeVisible();
  await page.keyboard.press("Escape");

  // 4. An existing task becomes a subtask: "Unteraufgabe" asks for the parent first – no error.
  await page.getByRole("button", { name: /^MKT-2 öffnen:/ }).click();
  await type.selectOption("subtask");
  const chooseParent = detail(page).getByRole("combobox", { name: "Übergeordnete Aufgabe für die Unteraufgabe" });
  await Promise.all([ticketSaved(page), chooseParent.selectOption({ label: "MKT-6 · Launch vorbereiten" })]);
  await expect(type).toHaveValue("subtask");
  await expect(detail(page).getByRole("button", { name: "Übergeordnete Aufgabe MKT-6 öffnen: Launch vorbereiten" })).toBeVisible();
  await expect(page.getByText("Eine Unteraufgabe braucht eine übergeordnete Story oder Aufgabe.")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // 5. The type filter narrows the list.
  await page.goto(`${path}/p/MKT?type=subtask`);
  await expect(page.locator("[data-ticket-row]")).toHaveCount(3);
});
