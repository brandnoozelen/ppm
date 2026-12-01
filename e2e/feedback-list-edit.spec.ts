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
  // "Berechnen" under the column, like ClickUp (feedback 2026-12-01): a click shows the sum.
  await table(page).getByRole("button", { name: "Budget berechnen" }).click();
  await expect(table(page).getByRole("button", { name: "Summe Budget: 15 € – Berechnung für Budget ausblenden" })).toBeVisible();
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
  await expect(table(page).getByRole("button", { name: "Summe Budget: 15 € – Berechnung für Budget ausblenden" })).toBeVisible(); // the calculation is remembered
});

test("list: subtasks fold under their task and are added right there", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ole@${uniqueDomain("listsub")}`, "Listsub GmbH");
  await page.goto(`${path}/p/MKT?group=none`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));

  // "+" on the row opens the input under the task; Enter creates, the input stays for the next one.
  await table(page).getByRole("button", { name: "Unteraufgabe zu MKT-1 hinzufügen" }).click();
  const input = table(page).getByRole("textbox", { name: "Neue Unteraufgabe in MKT-1 – Titel eingeben und Enter drücken" });
  await input.fill("Texte schreiben");
  await input.press("Enter");
  await expect(table(page).getByRole("button", { name: "MKT-6 öffnen: Texte schreiben" })).toBeVisible();
  await input.fill("Bilder auswählen");
  await input.press("Enter");
  await expect(table(page).getByRole("button", { name: "MKT-7 öffnen: Bilder auswählen" })).toBeVisible();
  await input.press("Escape");

  // The task folds them in and out; they are not repeated as rows of their own.
  const toggle = table(page).getByRole("button", { name: "2 Unteraufgaben von MKT-1" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(table(page).getByRole("button", { name: /^MKT-6 öffnen:/ })).toHaveCount(0);
  await page.reload();
  await expect(table(page).getByRole("button", { name: /^MKT-6 öffnen:/ })).toHaveCount(0);
  await waitForHydration(table(page).getByRole("button", { name: "2 Unteraufgaben von MKT-1" }));
  await table(page).getByRole("button", { name: "2 Unteraufgaben von MKT-1" }).click();
  await expect(table(page).getByRole("button", { name: /^MKT-6 öffnen:/ })).toHaveCount(1);
  await shot(page, "list-subtasks");

  // They are real subtasks of MKT-1.
  await table(page).getByRole("button", { name: /^MKT-6 öffnen:/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Übergeordnete Aufgabe MKT-1 öffnen:/ })).toBeVisible();
});

test("list: bulk due date, tag, duplicate and delete", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `pia@${uniqueDomain("listbulk")}`, "Listbulk GmbH");
  await page.goto(`${path}/p/MKT?group=none`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));

  // A tag to hand out (created in MKT-5's window).
  await table(page).getByRole("button", { name: /^MKT-5 öffnen:/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "+ Tag" }).click();
  const labelInput = page.getByRole("dialog").getByRole("textbox", { name: "Tag suchen oder neu anlegen …" });
  await labelInput.fill("Messe");
  await labelInput.press("Enter");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Tag Messe entfernen" })).toBeVisible();
  await labelInput.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const select = async (...keys: string[]) => {
    for (const key of keys) await table(page).getByRole("checkbox", { name: `${key} auswählen` }).check();
  };
  const bar = page.getByRole("region", { name: "Sammel-Aktionen" });

  // Due date for two tasks.
  await select("MKT-1", "MKT-2");
  await bar.getByRole("button", { name: "Datum" }).click();
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), bar.getByLabel("Fällig am").fill("2026-12-24")]);
  for (const key of ["MKT-1", "MKT-2"]) await expect(table(page).getByRole("textbox", { name: `Fälligkeit von ${key}` })).toHaveValue("2026-12-24");

  // A tag on top of the ones they have.
  await select("MKT-1", "MKT-2");
  await bar.getByRole("button", { name: "Tag hinzufügen" }).click();
  await Promise.all([page.waitForResponse((r) => r.request().method() === "PATCH" && r.ok()), page.getByRole("menuitem", { name: "Messe" }).click()]);
  await expect(page.locator("[data-ticket-row]", { hasText: "Messe" })).toHaveCount(3);

  // Duplicate: copies with the same title, due date and tag.
  const title1 = (await table(page).getByRole("button", { name: /^MKT-1 öffnen:/ }).getAttribute("aria-label"))!.replace(/^MKT-1 öffnen: /, "");
  await select("MKT-1", "MKT-2");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.ok()), bar.getByRole("button", { name: "Duplizieren" }).click()]);
  await expect(table(page).getByRole("button", { name: `MKT-6 öffnen: ${title1}` })).toBeVisible();
  await expect(table(page).getByRole("textbox", { name: "Fälligkeit von MKT-6" })).toHaveValue("2026-12-24");
  await expect(page.locator("[data-ticket-row]", { hasText: "Messe" })).toHaveCount(5);
  await shot(page, "list-bulk");

  // Delete asks first, then the copies are gone – also after a reload.
  await select("MKT-6", "MKT-7");
  await bar.getByRole("button", { name: "Löschen" }).click();
  await expect(bar.getByText("2 Aufgaben samt Unteraufgaben löschen?")).toBeVisible();
  await Promise.all([page.waitForResponse((r) => r.request().method() === "DELETE" && r.ok()), bar.getByRole("button", { name: "Löschen" }).click()]);
  await expect(table(page).getByRole("button", { name: /^MKT-6 öffnen:/ })).toHaveCount(0);
  await page.reload();
  await expect(table(page).getByRole("button", { name: /^MKT-[67] öffnen:/ })).toHaveCount(0);
  await expect(table(page).getByRole("button", { name: /^MKT-1 öffnen:/ })).toBeVisible();
});

test("list: drag & drop and arrow keys reorder tasks and move them to another status", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ida@${uniqueDomain("listdnd")}`, "Listdnd GmbH");
  await page.goto(`${path}/p/MKT?group=none`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  const order = async () =>
    (await page.locator("[data-ticket-row]").evaluateAll((rows) => rows.map((r) => r.querySelector("[aria-label$=' auswählen']")?.getAttribute("aria-label")?.replace(" auswählen", ""))));

  const before = await order();
  // ↑ on the grip of the second task moves it to the top.
  const second = before[1]!;
  await table(page).getByRole("button", { name: `${second} verschieben` }).focus();
  await Promise.all([ticketSaved(page), page.keyboard.press("ArrowUp")]);
  await expect.poll(order).toEqual([second, before[0], ...before.slice(2)]);

  // Dragging the first task below the last one.
  const now = await order();
  const lastRow = page.locator("[data-ticket-row]").last();
  const box = (await lastRow.boundingBox())!;
  await Promise.all([
    ticketSaved(page),
    table(page).getByRole("button", { name: `${now[0]} verschieben` }).dragTo(lastRow, { targetPosition: { x: 200, y: box.height - 4 } }),
  ]);
  await expect.poll(order).toEqual([...now.slice(1), now[0]]);
  await page.reload();
  await expect.poll(order).toEqual([...now.slice(1), now[0]]);

  // Grouped by status: dropped on another group's header, the task takes that status.
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  const header = table(page).getByRole("rowheader", { name: /In Arbeit/ });
  await Promise.all([ticketSaved(page), table(page).getByRole("button", { name: "MKT-1 verschieben" }).dragTo(header)]);
  await expect(table(page).getByRole("button", { name: /^Status von MKT-1/ })).toHaveAccessibleName(/In Arbeit/);
  await shot(page, "list-dnd");
});
