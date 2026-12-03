// Feedback 2026-12-03: files by drag & drop into the comment field (and sent without text), images
// dropped into the description show inline, files dropped elsewhere on the task land under "Dateien";
// the right column scrolls on its own and its width can be changed (remembered per person).
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { ticketSaved } from "./helpers/saved";

// 3×2 px PNG (invented test image).
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==";

/** Drags a PNG over `target` and drops it there, as the browser does for a file from the desktop. */
async function dropPng(page: Page, target: Locator, name: string) {
  const dataTransfer = await page.evaluateHandle(
    ([b64, fileName]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], fileName, { type: "image/png" }));
      return dt;
    },
    [PNG, name] as const,
  );
  await target.dispatchEvent("dragover", { dataTransfer });
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/attachments") && r.request().method() === "POST" && r.ok()),
    target.dispatchEvent("drop", { dataTransfer }),
  ]);
}

async function openTask(page: Page, label: string, key = "MKT-2") {
  await page.setViewportSize({ width: 1440, height: 900 });
  const path = await createWorkspace(page, `mia@${uniqueDomain(label)}`, `${label} GmbH`);
  await page.goto(`${path}/p/MKT?t=${key}`);
  const task = page.getByRole("dialog");
  await waitForHydration(task.getByRole("combobox", { name: "Kommentar schreiben" }));
  return task;
}

test("comment field: a dropped file is attached and can be sent without text", async ({ page }) => {
  const task = await openTask(page, "dropcomment");
  const field = task.getByRole("combobox", { name: "Kommentar schreiben" });
  const send = task.getByRole("button", { name: "Senden", exact: true });
  await expect(send).toBeDisabled();
  await dropPng(page, field, "skizze.png");
  await expect(task.getByText("skizze.png")).toBeVisible();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(task.getByRole("list", { name: "Angehängte Dateien" }).getByRole("link", { name: /skizze\.png/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("list", { name: "Angehängte Dateien" }).getByRole("link", { name: /skizze\.png/ })).toBeVisible();
});

test("description: a dropped image shows inline; elsewhere on the task it goes to Dateien", async ({ page }) => {
  const task = await openTask(page, "dropdesc");
  // Upload, then the description is saved with the image in it.
  const saved = ticketSaved(page);
  await dropPng(page, task.getByRole("button", { name: "Beschreibung hinzufügen …" }), "moodboard.png");
  await saved;
  const img = task.getByRole("img", { name: "moodboard.png" });
  await expect(img).toBeVisible();
  expect(await img.getAttribute("src")).toMatch(/^\/api\/w\/[0-9a-f-]{36}\/attachments\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("img", { name: "moodboard.png" })).toBeVisible();

  // Dropped on the title: a file of the task, the "Dateien" tab opens.
  const again = page.getByRole("dialog");
  await waitForHydration(again.getByRole("textbox", { name: "Titel" }));
  await dropPng(page, again.getByRole("textbox", { name: "Titel" }), "logo.png");
  await expect(again.getByRole("tab", { name: /^Dateien/ })).toHaveAttribute("aria-selected", "true");
  await expect(again.getByRole("button", { name: "logo.png groß anzeigen" })).toBeVisible();
});

test("right column scrolls on its own and keeps the width set at its edge", async ({ page }) => {
  const task = await openTask(page, "sidewidth");
  const edge = task.getByRole("separator", { name: "Breite von Kommentaren, Aktivität und Dateien" });
  await expect(edge).toHaveAttribute("aria-valuenow", "420");
  // Its own scroll box, apart from the task content on the left.
  const scrolls = await task.getByRole("tablist").evaluate((el) => {
    let node: HTMLElement | null = el.parentElement;
    while (node && getComputedStyle(node).overflowY !== "auto") node = node.parentElement;
    return node?.contains(document.querySelector("#ticket-title")) === false;
  });
  expect(scrolls).toBe(true);

  await waitForHydration(edge);
  await edge.focus();
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes("ticketSideWidth")),
    page.keyboard.press("ArrowLeft"),
  ]);
  await expect(edge).toHaveAttribute("aria-valuenow", "460");
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("separator", { name: "Breite von Kommentaren, Aktivität und Dateien" })).toHaveAttribute("aria-valuenow", "460");
});
