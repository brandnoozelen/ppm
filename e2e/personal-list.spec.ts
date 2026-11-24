// "Persönliche Liste" (ADR 023): a private space per person, reached from the main navigation,
// not in the sidebar tree; only its owner can be responsible. Who else cannot see it is covered by
// src/db/__tests__/personal.db.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("personal list: own private space from the navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `pl@${uniqueDomain("personal")}`, "privat GmbH");
  await page.goto(path);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  const link = nav.getByRole("link", { name: /Persönliche Liste/ });
  await waitForHydration(link);
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Persönliche Liste" })).toBeVisible();
  await expect(page).toHaveURL(/\/p\/P[A-Z0-9]{5}/);
  await expect(link).toHaveAttribute("aria-current", "page");

  const quickAdd = page.getByRole("textbox", { name: /Neue Aufgabe/ });
  await waitForHydration(quickAdd);
  await quickAdd.fill("Remind Kashyap");
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/tickets")), quickAdd.press("Enter")]);
  await expect(page.getByRole("table", { name: /Aufgaben in/ }).getByText("Remind Kashyap")).toBeVisible();

  // Not a space in the sidebar tree.
  const sidebar = page.getByRole("complementary", { name: "Seitenleiste" });
  await expect(sidebar.getByRole("button", { name: "Persönliche Liste aufklappen" })).toHaveCount(0);
  await shot(page, "personal-list");

  // A second visit opens the same list.
  const url = page.url();
  await page.goto(`${path}/personal`);
  await expect(page).toHaveURL(url.replace(/\?.*$/, ""));
});
