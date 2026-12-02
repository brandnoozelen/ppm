// Feedback 2026-11-27 (Sprint 11c): list columns are moved and resized and stay that way per person;
// the field columns are remembered per space; folders and lists in the sidebar can be reordered.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const table = (page: Page) => page.getByRole("table", { name: /Aufgaben in/ });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Seitenleiste" });
/** A server action saving `field` (preferences, sidebar moves). */
const saved = (page: Page, field: string) =>
  page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined && (r.request().postData() ?? "").includes(field));
const headers = (page: Page) => table(page).locator("thead th").evaluateAll((ths) => ths.map((th) => th.getAttribute("title")).filter(Boolean));

test("list columns: move and resize, remembered per person and view; field columns remembered per space", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `mia@${uniqueDomain("layout")}`, "Layout GmbH");
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  // The status is the icon before the title (feedback 2026-12-01), no column of its own.
  await expect.poll(() => headers(page)).toEqual(["Person", "Verantwortlich", "Fällig", "Priorität", "Kommentare"]);

  // Keyboard: ← on the grip of "Fällig" twice moves it in front of "Verantwortlich", then "Person".
  const dueGrip = table(page).getByRole("button", { name: "Spalte Fällig verschieben (Pfeil links/rechts)" });
  await waitForHydration(dueGrip);
  // The header islands hydrate late on a slow machine: press again until the column has moved.
  const firstSave = saved(page, "listLayout");
  await expect(async () => {
    if ((await headers(page))[0] !== "Fällig") {
      await dueGrip.focus();
      await page.keyboard.press("ArrowLeft");
    }
    expect(await headers(page)).toEqual(["Fällig", "Person", "Verantwortlich", "Priorität", "Kommentare"]);
  }).toPass({ timeout: 20_000 });
  await firstSave;

  // Mouse: "Priorität" dragged onto the left half of "Fällig".
  const status = table(page).locator("thead th[title='Fällig']");
  await Promise.all([
    saved(page, "listLayout"),
    table(page).getByRole("button", { name: "Spalte Priorität verschieben (Pfeil links/rechts)" }).dragTo(status, { targetPosition: { x: 4, y: 10 } }),
  ]);
  await expect.poll(() => headers(page)).toEqual(["Priorität", "Fällig", "Person", "Verantwortlich", "Kommentare"]);

  // Width: → on the edge widens "Fällig" by 16 px.
  const edge = table(page).getByRole("separator", { name: "Breite der Spalte Fällig" });
  const before = Number(await edge.getAttribute("aria-valuenow"));
  await edge.focus();
  await Promise.all([saved(page, "listLayout"), page.keyboard.press("ArrowRight")]);
  await expect(edge).toHaveAttribute("aria-valuenow", String(before + 16));
  await shot(page, "layout-columns");

  await page.reload();
  await expect.poll(() => headers(page)).toEqual(["Priorität", "Fällig", "Person", "Verantwortlich", "Kommentare"]);
  await waitForHydration(table(page).getByRole("separator", { name: "Breite der Spalte Fällig" }));
  await expect(table(page).getByRole("separator", { name: "Breite der Spalte Fällig" })).toHaveAttribute("aria-valuenow", String(before + 16));

  // A field column stays switched on for this space, also without anything in the address.
  await page.goto(`${path}/settings/fields`);
  const form = page.getByRole("region", { name: "Neues Feld" });
  await waitForHydration(form.getByRole("button", { name: "Feld anlegen" }));
  await form.getByRole("textbox", { name: "Name des Feldes" }).fill("Kanal");
  await form.getByRole("combobox", { name: "Feldtyp" }).selectOption("text");
  await form.getByRole("button", { name: "Feld anlegen" }).click();
  await expect(page.getByText("„Kanal“ ist angelegt.")).toBeVisible();
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(page.getByRole("textbox", { name: /Neue Aufgabe/ }));
  await page.locator("summary", { hasText: "Spalten" }).click();
  await Promise.all([saved(page, "listLayout"), page.getByRole("checkbox", { name: "Kanal" }).click()]);
  await expect(page).not.toHaveURL(/fields=/);
  await page.goto(`${path}/p/MKT`);
  await expect(table(page).getByRole("columnheader", { name: /Kanal/ })).toBeVisible();
});

test("sidebar: folders and lists of a space are reordered and moved with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `jan@${uniqueDomain("sidednd")}`, "Sidednd GmbH");
  await page.goto(`${path}/p/MKT`);
  await waitForHydration(sidebar(page).getByRole("button", { name: "Marketing aufklappen" }));
  await sidebar(page).getByRole("button", { name: "Marketing aufklappen" }).click();

  const newFolder = async (name: string) => {
    await sidebar(page).getByRole("button", { name: "Neuer Ordner" }).click();
    const dialog = page.getByRole("dialog", { name: "Neuer Ordner" });
    await dialog.getByRole("textbox", { name: "Name des Ordners" }).fill(name);
    await dialog.getByRole("button", { name: "Anlegen" }).click();
    await expect(sidebar(page).getByRole("button", { name, exact: true })).toBeVisible();
  };
  await newFolder("Erster");
  await newFolder("Zweiter");
  // A list directly in the space.
  await sidebar(page).getByRole("button", { name: "Neue Liste" }).click();
  const dialog = page.getByRole("dialog", { name: "Neue Liste" });
  await dialog.getByRole("textbox", { name: "Name der Liste" }).fill("Lose");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(sidebar(page).getByRole("link", { name: /Lose/ })).toBeVisible();

  const folderOrder = () => sidebar(page).getByRole("button", { name: /^(Erster|Zweiter)$/ }).allInnerTexts();
  await expect.poll(folderOrder).toEqual(["Erster", "Zweiter"]);

  // dnd-kit's keyboard drag: Space, arrow, Space (it measures between key presses).
  const keyDrag = async (handle: string, key: string, field: string) => {
    await sidebar(page).getByRole("button", { name: handle }).focus();
    await page.keyboard.press("Space");
    await page.waitForTimeout(200);
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
    await Promise.all([saved(page, field), page.keyboard.press("Space")]);
  };
  await keyDrag("Ordner Zweiter verschieben", "ArrowUp", "folderId");
  await expect.poll(folderOrder).toEqual(["Zweiter", "Erster"]);

  // The loose list goes into the folder right above it.
  await keyDrag("Liste Lose verschieben", "ArrowUp", "listId");
  const inErster = () => sidebar(page).locator("li", { has: page.getByRole("button", { name: "Erster", exact: true }) }).getByRole("link", { name: /Lose/ });
  await expect(inErster()).toBeVisible();
  await page.reload();
  await expect.poll(folderOrder).toEqual(["Zweiter", "Erster"]);
  await expect(inErster()).toBeVisible();
  await shot(page, "layout-sidebar");
});
