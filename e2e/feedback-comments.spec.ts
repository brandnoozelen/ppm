// Feedback 2026-11-27 (Sprint 11e): replies to a comment, emoji reactions and emoji in the text.
import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("comments: reply in a thread, react with an emoji, insert an emoji", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `ida@${uniqueDomain("comments")}`, "Comments GmbH");
  await page.goto(`${path}/p/MKT?t=MKT-2`);
  const task = page.getByRole("dialog");
  const field = task.getByRole("combobox", { name: "Kommentar schreiben" });
  await waitForHydration(field);

  // A comment with an emoji from the picker.
  await field.fill("Passt das so ");
  await task.getByRole("button", { name: "Emoji einfügen" }).first().click();
  await task.getByRole("group", { name: "Emoji einfügen" }).getByRole("button", { name: "🚀" }).click();
  await expect(field).toHaveValue("Passt das so 🚀");
  await field.press("ControlOrMeta+Enter");
  const first = task.getByRole("listitem").filter({ hasText: "Passt das so 🚀" }).first();
  await expect(first).toBeVisible();

  // A reaction: chip with count 1, pressed; a second click takes it back.
  await first.getByRole("button", { name: "Reaktion hinzufügen" }).click();
  await task.getByRole("group", { name: "Reaktion hinzufügen" }).getByRole("button", { name: "👍" }).click();
  const thumbs = first.getByRole("button", { name: "👍 von dir" });
  await expect(thumbs).toHaveAttribute("aria-pressed", "true");
  await expect(thumbs).toContainText("1");

  // A reply in the thread.
  await first.getByRole("button", { name: /antworten$/ }).click();
  const reply = task.getByRole("combobox", { name: /antworten$/ });
  await reply.fill("Ja, passt.");
  await reply.press("ControlOrMeta+Enter");
  const thread = task.getByRole("list", { name: /^Antworten auf / });
  await expect(thread.getByText("Ja, passt.")).toBeVisible();
  await shot(page, "comments-thread");

  // Everything is stored.
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("list", { name: /^Antworten auf / }).getByText("Ja, passt.")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "👍 von dir" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "👍 von dir" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "👍 von dir" })).toHaveCount(0);
});

test("comments: a file sent with a comment shows under it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `jon@${uniqueDomain("cfiles")}`, "Cfiles GmbH");
  await page.goto(`${path}/p/MKT?t=MKT-2`);
  const task = page.getByRole("dialog");
  const field = task.getByRole("combobox", { name: "Kommentar schreiben" });
  await waitForHydration(field);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==", "base64");
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/attachments") && r.request().method() === "POST" && r.ok()),
    task.locator('input[type="file"]').first().setInputFiles({ name: "entwurf.png", mimeType: "image/png", buffer: png }),
  ]);
  await expect(task.getByText("entwurf.png")).toBeVisible();
  await field.fill("Hier der Entwurf");
  await field.press("ControlOrMeta+Enter");
  const files = task.getByRole("list", { name: "Angehängte Dateien" });
  await expect(files.getByRole("link", { name: /entwurf\.png/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("list", { name: "Angehängte Dateien" }).getByRole("link", { name: /entwurf\.png/ })).toBeVisible();
  await shot(page, "comments-file");
});
