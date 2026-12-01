// Preparation for the ClickUp move: further people and start date (ADR 009), workspace labels
// (ADR 010) and the per-person ticket view (big window by default, docked panel optional).
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });
const row = (page: Page, key: string) => table(page).locator("tr", { has: page.getByRole("button", { name: new RegExp(`^${key} öffnen:`) }) });
// Screenshots for a visual check when SHOTS is set (e.g. SHOTS=/tmp/shots pnpm test:e2e clickup-prep).
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false });
};

async function openList(page: Page, label: string) {
  const path = await createWorkspace(page, `lea@${uniqueDomain(label)}`, `${label} GmbH`);
  await page.goto(`${path}/p/MKT?view=list`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  return path;
}

test("further people and start date in the big ticket window", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openList(page, "people");
  await row(page, "MKT-1").getByRole("button", { name: / öffnen: / }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("textbox", { name: "Titel" })).toBeVisible();

  // MKT-1 of the template belongs to Lea – the main assignee is never offered as a further person,
  // so she is the main assignee first, then moves to the further people.
  await expect(detail.getByRole("button", { name: "Weitere Person zu MKT-1 hinzufügen" })).toHaveCount(0);
  await detail.getByRole("button", { name: /^Zuständig für MKT-1/ }).click();
  await Promise.all([ticketSaved(page), page.getByRole("menuitem", { name: "Nicht zugewiesen" }).click()]);
  await detail.getByRole("button", { name: "Weitere Person zu MKT-1 hinzufügen" }).click();
  await Promise.all([ticketSaved(page), page.getByRole("menuitem", { name: /\(du\)$/ }).click()]);
  await expect(detail.getByRole("list", { name: "Weitere Personen" }).getByRole("button", { name: /entfernen$/ })).toBeVisible();

  // Start date after the due date is not offered (max), a valid one saves.
  await Promise.all([ticketSaved(page), detail.getByRole("textbox", { name: "Fälligkeit von MKT-1" }).fill("2031-03-10")]);
  await Promise.all([ticketSaved(page), detail.getByRole("textbox", { name: "Start von MKT-1" }).fill("2031-03-02")]);
  await expect(detail.getByRole("textbox", { name: "Start von MKT-1" })).toHaveAttribute("max", "2031-03-10");

  await detail.getByRole("tab", { name: "Aktivität" }).click();
  await expect(detail.getByText(/weitere Personen hinzugefügt/)).toBeVisible();
  await expect(detail.getByText(/hat den Start auf/)).toBeVisible();
  await shot(page, "ticket-window");

  // "Nur meine" also finds tickets where I am a further person.
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
  await page.getByRole("button", { name: /Nur meine/ }).click();
  await expect(row(page, "MKT-1")).toBeVisible();
});

test("docked panel: list stays usable, width by keyboard, choice is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openList(page, "panel");
  await row(page, "MKT-1").getByRole("button", { name: / öffnen: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Als Seitenleiste anzeigen" }).click();

  const panel = page.getByRole("complementary", { name: "MKT-1" });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The list next to it still works: another row opens in the same panel.
  await row(page, "MKT-2").getByRole("button", { name: / öffnen: / }).click();
  await expect(page.getByRole("complementary", { name: "MKT-2" })).toBeVisible();

  const handle = page.getByRole("separator", { name: "Breite der Seitenleiste" });
  const before = Number(await handle.getAttribute("aria-valuenow"));
  await handle.focus();
  // The width is saved by a server action (POST with a Next-Action header).
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().headers()["next-action"])), page.keyboard.press("ArrowLeft")]);
  await expect(handle).toHaveAttribute("aria-valuenow", String(before + 40));
  await shot(page, "ticket-panel");

  // Remembered per person: after a reload the ticket opens docked again.
  await page.reload();
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  await expect(page.getByRole("complementary", { name: "MKT-2" })).toBeVisible();
  await expect(page.getByRole("separator", { name: "Breite der Seitenleiste" })).toHaveAttribute("aria-valuenow", String(before + 40));

  // Esc inside the panel closes it; switching back gives the big window.
  // The panel is a lazily loaded island: wait until its buttons are hydrated before switching.
  const toWindow = page.getByRole("complementary", { name: "MKT-2" }).getByRole("button", { name: "Als großes Fenster anzeigen" });
  await waitForHydration(toWindow);
  await toWindow.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("workspace labels: filter by several, group by label, manage in settings", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await openList(page, "labels");
  for (const [key, name] of [["MKT-1", "Herbstaktion"], ["MKT-2", "Messe"]] as const) {
    await row(page, key).getByRole("button", { name: / öffnen: / }).click();
    // "+ Tag" opens the picker: search or create, ticked tags apply at once; Esc closes the picker first.
    await page.getByRole("dialog").getByRole("button", { name: "+ Tag" }).click();
    const input = page.getByRole("dialog").getByRole("textbox", { name: "Tag suchen oder neu anlegen …" });
    await input.fill(name);
    await Promise.all([ticketSaved(page), input.press("Enter")]);
    await expect(page.getByRole("dialog").getByRole("button", { name: `Tag ${name} entfernen` })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("checkbox", { name })).toBeChecked();
    await input.press("Escape");
    await expect(input).toBeHidden();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  }

  // Group by label.
  await page.getByRole("combobox", { name: /Gruppieren/ }).selectOption("label");
  await expect(table(page).getByRole("checkbox", { name: "Alle in „Herbstaktion“ auswählen" })).toBeVisible();
  await expect(table(page).getByRole("checkbox", { name: "Alle in „Messe“ auswählen" })).toBeVisible();
  await shot(page, "group-by-label");

  // Filter: both labels → both tickets, nothing else.
  await page.goto(`${path}/p/MKT?view=list`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  const filterButton = page.getByRole("button", { name: /^Filter/ }).first();
  if ((await filterButton.getAttribute("aria-expanded")) === "false") await filterButton.click();
  for (const name of ["Herbstaktion", "Messe"]) {
    await page.getByRole("button", { name: /^Tag/ }).click();
    await page.getByRole("menuitem", { name }).click();
  }
  await expect(row(page, "MKT-1")).toBeVisible();
  await expect(row(page, "MKT-2")).toBeVisible();
  await expect(row(page, "MKT-3")).toHaveCount(0);

  // Settings → Labels: rename for every project.
  await page.goto(`${path}/settings/tags`);
  await page.getByRole("textbox", { name: "Name von Herbstaktion" }).fill("Herbst 2026");
  await page.getByRole("listitem").filter({ has: page.getByRole("textbox", { name: "Name von Herbstaktion" }) }).getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Gespeichert.")).toBeVisible();
  await shot(page, "labels-settings");
  await page.goto(`${path}/p/MKT?view=list&group=label`);
  await expect(table(page).getByRole("checkbox", { name: "Alle in „Herbst 2026“ auswählen" })).toBeVisible();
});
