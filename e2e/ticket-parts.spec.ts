import { expect, test, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";
import { png } from "./helpers/images";
import { MAX_SUBTASKS } from "../src/lib/limits";

const detail = (page: Page) => page.getByRole("dialog");

async function openTicket(page: Page, label: string, name = "Lea Becker", key = "MKT-1") {
  const email = `${name.toLowerCase().replace(" ", ".")}@${uniqueDomain(label)}`;
  const path = await createWorkspace(page, email, `${label} GmbH`);
  await page.goto(`${path}/p/MKT?t=${key}`);
  await expect(detail(page).getByRole("textbox", { name: "Titel" })).toBeVisible();
  await waitForHydration(detail(page).getByRole("textbox", { name: "Titel" }));
  return path;
}

test("subtasks: more than the old 5, progress in list and board, activity", async ({ page }) => {
  const path = await openTicket(page, "subtasks");
  const input = detail(page).getByRole("textbox", { name: "Punkt zur Checkliste hinzufügen" });
  for (let i = 1; i <= 5; i++) {
    await input.fill(`Schritt ${i}`);
    await input.press("Enter");
    await expect(detail(page).getByRole("checkbox", { name: `Schritt ${i} erledigt` })).toBeVisible();
  }
  // The old limit of 5 is gone (ADR 024): the input stays open up to MAX_SUBTASKS.
  await expect(input).toBeEnabled();

  await detail(page).getByRole("checkbox", { name: "Schritt 1 erledigt" }).check();
  await detail(page).getByRole("checkbox", { name: "Schritt 2 erledigt" }).check();
  await expect(detail(page).getByText(`2/5 · 5/${MAX_SUBTASKS}`)).toBeVisible();

  await detail(page).getByRole("tab", { name: "Aktivität" }).click();
  await expect(detail(page).getByText("hat „Schritt 2“ abgehakt")).toBeVisible();

  await page.keyboard.press("Escape");
  const row = page.locator("tr", { has: page.getByRole("button", { name: /^MKT-1 öffnen:/ }) });
  await expect(row.getByText("2/5")).toBeVisible();
  await page.goto(`${path}/p/MKT?view=board`);
  await expect(page.locator("[data-card]").filter({ hasText: "MKT-1" }).getByText("2/5")).toBeVisible();
});

test("attachments: images as preview, documents as download, fakes and programs refused, remove", async ({ page }) => {
  await openTicket(page, "attach");
  await detail(page).getByRole("tab", { name: /^Dateien/ }).click();
  const fileInput = detail(page).locator('input[type="file"]');

  await fileInput.setInputFiles({ name: "verlauf.png", mimeType: "image/png", buffer: png(40, 30) });
  await expect(detail(page).getByRole("button", { name: "verlauf.png groß anzeigen" })).toBeVisible();

  // Big images stay as they are (no shrinking since ADR 012).
  const big = png(400, 300, true);
  await fileInput.setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: big });
  await expect(detail(page).getByRole("button", { name: "foto.png groß anzeigen" })).toBeVisible();

  // A PDF becomes a download tile; the server sends it as attachment, never inline.
  const pdf = Buffer.from("%PDF-1.7\n" + "x".repeat(200_000));
  await fileInput.setInputFiles({ name: "Briefing.pdf", mimeType: "application/pdf", buffer: pdf });
  const download = detail(page).getByRole("link", { name: /^Briefing\.pdf herunterladen/ });
  await expect(download).toBeVisible();
  const res = await page.request.get(new URL((await download.getAttribute("href"))!, page.url()).toString());
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect((await res.body()).byteLength).toBe(pdf.byteLength);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/attachments.png` });

  // Bigger than the proxy's 10 MB body buffer: the upload API must stream it unchanged.
  const uploadUrl = new URL((await fileInput.getAttribute("data-upload-url"))!, page.url()).toString();
  const zip = Buffer.alloc(12 * 1024 * 1024, 7);
  zip.write("PK\x03\x04", 0, "latin1");
  const up = await page.request.post(uploadUrl, { data: zip, headers: { "content-type": "application/octet-stream", "x-file-name": "gross.zip", origin: new URL(page.url()).origin } });
  expect(up.status()).toBe(200);
  expect((await up.json()).bytes).toBe(zip.byteLength);

  // A text file disguised as PNG and a Windows program are refused by the server.
  await fileInput.setInputFiles({ name: "boese.png", mimeType: "image/png", buffer: Buffer.from("<svg><script>alert(1)</script></svg>") });
  await expect(page.getByRole("alert").filter({ hasText: "Die Datei heißt wie ein Bild, ist aber keins." })).toBeVisible();
  await fileInput.setInputFiles({ name: "rechnung.pdf", mimeType: "application/pdf", buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]) });
  await expect(page.getByRole("alert").filter({ hasText: "Dieser Dateityp ist nicht erlaubt" })).toBeVisible();

  await detail(page).getByRole("button", { name: "verlauf.png groß anzeigen" }).click();
  await expect(page.getByRole("dialog", { name: "verlauf.png" }).getByRole("img", { name: "verlauf.png" })).toBeVisible();
  await page.getByRole("dialog", { name: "verlauf.png" }).getByRole("button", { name: "Schließen" }).click();

  await detail(page).getByRole("button", { name: "Anhang verlauf.png entfernen" }).click();
  await expect(detail(page).getByRole("button", { name: "verlauf.png groß anzeigen" })).toHaveCount(0);
});

test("attachments are served to members only", async ({ browser }) => {
  const a = await browser.newPage();
  await openTicket(a, "attach-a");
  await detail(a).getByRole("tab", { name: /^Dateien/ }).click();
  await detail(a).locator('input[type="file"]').setInputFiles({ name: "intern.png", mimeType: "image/png", buffer: png(20, 20) });
  const img = detail(a).getByRole("img", { name: "intern.png" });
  await expect(img).toBeVisible();
  const imgUrl = new URL((await img.getAttribute("src"))!, a.url()).toString();
  const own = await a.request.get(imgUrl);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toBe("image/png");
  expect(own.headers()["x-content-type-options"]).toBe("nosniff");

  const b = await browser.newPage();
  await openTicket(b, "attach-b");
  expect((await b.request.get(imgUrl)).status()).toBe(404);
  expect((await (await browser.newContext()).request.get(imgUrl)).status()).toBe(401);
});

test("comments with @mention and Markdown; description renders Markdown", async ({ page }) => {
  await openTicket(page, "comments", undefined, "MKT-2"); // MKT-1 (tutorial) already has a description

  await detail(page).getByRole("button", { name: "Beschreibung hinzufügen …" }).click();
  const desc = detail(page).getByRole("textbox", { name: "Beschreibung" });
  await desc.fill("**Wichtig:** Termin klären\n\n- Raum\n- Catering");
  await desc.blur();
  await expect(detail(page).locator("strong", { hasText: "Wichtig:" })).toBeVisible();
  await expect(detail(page).getByRole("listitem").filter({ hasText: "Catering" })).toBeVisible();

  const composer = detail(page).getByRole("combobox", { name: "Kommentar schreiben" });
  await composer.click();
  await composer.pressSequentially("Bitte prüfen @Le");
  await expect(detail(page).getByRole("listbox", { name: "Personen erwähnen" })).toBeVisible();
  await composer.press("Enter");
  await composer.pressSequentially("– danke *sehr*");
  // The composer shows the name; the stored token is only built on send.
  await expect(composer).toHaveValue("Bitte prüfen @Lea Becker – danke *sehr*");
  await detail(page).getByRole("button", { name: "Senden" }).click();

  const list = detail(page).getByRole("tabpanel");
  await expect(list.getByText("@Lea Becker")).toBeVisible();
  await expect(list.locator("em", { hasText: "sehr" })).toBeVisible();
  await expect(detail(page).getByRole("tab", { name: "Kommentare · 1" })).toBeVisible();

  await list.getByRole("button", { name: "Bearbeiten" }).click();
  const edit = list.getByRole("combobox", { name: "Kommentar schreiben" }).first();
  await edit.fill("Erledigt, danke!");
  await list.getByRole("button", { name: "Speichern" }).click();
  await expect(list.getByText("Erledigt, danke!")).toBeVisible();
  await expect(list.getByText(/bearbeitet/)).toBeVisible();

  await list.getByRole("button", { name: "Löschen" }).click();
  await expect(list.getByText("Noch keine Kommentare.")).toBeVisible();
});
