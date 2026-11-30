// Rail, profile and personal settings (ADR 013–015).
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { png } from "./helpers/images";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

async function start(page: Page, label: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `lea.becker@${uniqueDomain(label)}`, `${label} GmbH`);
  await waitForHydration(page.getByRole("button", { name: /^Konto von/ }));
  return path;
}

test("rail: gear menu and the picture lead to profile and settings; profile name and picture", async ({ page }) => {
  const path = await start(page, "rail");
  const rail = page.getByRole("navigation", { name: "Workspace und persönliches Menü" });
  await expect(rail.getByRole("link", { name: "rail GmbH" })).toBeVisible();

  await rail.getByRole("button", { name: /^Konto von/ }).click();
  for (const item of ["Profil", "Sicherheit", "Einstellungen"]) await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
  await page.getByRole("menuitem", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();

  await rail.getByRole("link", { name: /^Profil von/ }).click();
  await expect(page).toHaveURL(`${path}/settings/profile`);
  const name = page.getByRole("textbox", { name: "Dein Name" });
  await name.fill("Lea B. Becker");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Gespeichert.")).toBeVisible();

  await page.locator("#avatar-upload").setInputFiles({ name: "ich.png", mimeType: "image/png", buffer: png(64, 64) });
  await expect(page.getByRole("button", { name: "Bild entfernen" })).toBeVisible();
  const img = rail.getByRole("img", { name: "Lea B. Becker" });
  await expect(img).toBeVisible();
  const src = await img.getAttribute("src");
  expect(src).toMatch(/^\/api\/avatars\/[0-9a-f-]{36}$/);
  expect((await page.request.get(src!)).headers()["content-type"]).toBe("image/png");
  await shot(page, "profile");

  // Not an image → refused.
  await page.locator("#avatar-upload").setInputFiles({ name: "ich.png", mimeType: "image/png", buffer: Buffer.from("<svg/>") });
  await expect(page.getByRole("alert").filter({ hasText: "Bitte ein Bild" })).toBeVisible();

  await page.getByRole("button", { name: "Bild entfernen" }).click();
  await expect(page.getByRole("button", { name: "Bild hochladen" })).toBeVisible();
  // The button can show before the next request sees the removal (slow CI server): poll.
  await expect.poll(async () => (await page.request.get(src!)).status()).toBe(404);
});

test("appearance: dark mode per device, preset and own colors with contrast correction", async ({ page }) => {
  const path = await start(page, "colors");
  await page.goto(`${path}/settings/preferences`);
  await waitForHydration(page.getByRole("radio", { name: "Dunkel" }));

  await page.getByRole("radio", { name: "Dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("radio", { name: "Hell" }).click();

  await page.getByRole("button", { name: "Wald" }).click();
  await page.getByRole("textbox", { name: "Akzent als Hex-Wert" }).fill("#F5C400");
  await expect(page.getByText("Akzent angepasst.")).toBeVisible();
  await page.getByRole("button", { name: "Speichern", exact: true }).first().click();
  await expect(page.getByText("Gespeichert.").first()).toBeVisible();
  await page.reload();
  // The yellow accent was darkened until text reaches 4.5:1 on white.
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  expect(accent).not.toBe("#f5c400");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--rail").trim())).toBe("#16241b");
  await shot(page, "appearance");

  await page.getByRole("button", { name: "Auf Workspace-Standard zurücksetzen" }).click();
  await page.reload();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--rail").trim())).toBe("#2a1f18");
});

test("notifications: quiet time and desktop switch are saved", async ({ page }) => {
  const path = await start(page, "notify");
  await page.goto(`${path}/settings/preferences#notifications`);
  const section = page.locator("#notifications");
  await waitForHydration(section.getByRole("radio", { name: /^Sofort/ }));
  await section.getByRole("radio", { name: /^Sofort/ }).check();
  await section.getByRole("checkbox", { name: /Nicht stören/ }).check();
  await section.getByLabel("Von", { exact: true }).fill("21:00");
  await section.getByLabel("Bis", { exact: true }).fill("06:30");
  await section.getByRole("checkbox", { name: /^Desktop-Benachrichtigungen/ }).check();
  await section.getByRole("button", { name: "Speichern" }).click();
  await expect(section.getByText("Gespeichert.")).toBeVisible();
  await shot(page, "notifications");
  await page.reload();
  await expect(section.getByRole("radio", { name: /^Sofort/ })).toBeChecked();
  await expect(section.getByLabel("Von", { exact: true })).toHaveValue("21:00");
  await expect(section.getByRole("checkbox", { name: /^Desktop-Benachrichtigungen/ })).toBeChecked();
});

test("sidebar order, settings tabs, tags for members, clickable overview", async ({ page }) => {
  const path = await start(page, "hub");
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await expect(nav.getByRole("link")).toHaveText(["Übersicht", "Dashboard", "Meine Aufgaben", "Persönliche Liste", /^Inbox/]);

  // Overview: a ticket opens in its project.
  await page.getByRole("link", { name: /MKT-2/ }).click();
  await expect(page).toHaveURL(new RegExp(`${path}/p/MKT\\?t=MKT-2$`));
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Titel" })).toBeVisible();

  // Settings: all former sidebar pages as tabs; a new tag from the settings.
  await page.goto(`${path}/settings/preferences`);
  const tabs = page.getByRole("navigation", { name: "Einstellungen" });
  for (const tab of ["Profil", "Darstellung & Benachrichtigungen", "Sicherheit", "API & Claude", "Mitglieder", "Tags", "Daten", "Integrationen"]) {
    await expect(tabs.getByRole("link", { name: tab, exact: true })).toBeVisible();
  }
  await tabs.getByRole("link", { name: "Tags", exact: true }).click();
  await page.getByRole("textbox", { name: "Name des neuen Tags" }).fill("Messe 2027");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByText("„Messe 2027“ ist angelegt.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name von Messe 2027" })).toBeVisible();
  await shot(page, "settings-tags");
  await page.goto(`${path}/settings/labels`);
  await expect(page).toHaveURL(`${path}/settings/tags`);
});
