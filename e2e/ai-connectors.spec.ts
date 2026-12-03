// Feedback 2026-12-03: besides Claude, ChatGPT and Gemini Enterprise connect to /mcp. ChatGPT
// registers itself like claude.ai (its callback is a known address); Gemini Enterprise needs a
// fixed client with a secret, created by an admin under settings → API & KI, and sends neither
// PKCE nor a `resource`.
import { createHash, randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createWorkspace, uniqueDomain } from "./helpers/auth";
import { waitForHydration } from "./helpers/hydration";

const CHATGPT = "https://chatgpt.com/connector_platform_oauth_redirect";
const GEMINI = "https://vertexaisearch.cloud.google.com/oauth-redirect";
const SCOPES = "openid profile email offline_access";

const rpc = (api: APIRequestContext, accessToken: string, name: string) =>
  api.post("/mcp", {
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } },
  });

/** Intercepts redirects to the platform (never the real one); `next()` is the URL of the next. */
async function catchRedirects(page: Page, origin: string) {
  const seen: URL[] = [];
  const waiters: Array<(u: URL) => void> = [];
  await page.route(`${origin}/**`, async (route) => {
    const u = new URL(route.request().url());
    const w = waiters.shift();
    if (w) w(u);
    else seen.push(u);
    await route.fulfill({ status: 200, body: "ok" });
  });
  return { next: () => new Promise<URL>((resolve) => (seen.length ? resolve(seen.shift()!) : waiters.push(resolve))) };
}

/** Clicks "Erlauben" and returns the code from the (intercepted) redirect. */
async function allow(page: Page, redirects: { next: () => Promise<URL> }) {
  const redirected = redirects.next();
  await page.getByRole("button", { name: "Erlauben" }).click();
  const url = await redirected;
  expect(url.searchParams.get("error"), url.searchParams.get("error_description") ?? "").toBeNull();
  expect(url.searchParams.get("state")).toBe("st4te");
  return url.searchParams.get("code")!;
}

/** The audience /mcp announces (RFC 9728), as connectors read it. */
async function mcpResource(api: APIRequestContext) {
  const probe = await api.post("/mcp", { headers: { "Content-Type": "application/json" }, data: {} });
  const metaUrl = /resource_metadata="([^"]+)"/.exec(probe.headers()["www-authenticate"] ?? "")?.[1];
  return (await (await api.get(new URL(metaUrl!).pathname)).json()).resource as string;
}

test("ChatGPT: registers itself, its callback is shown as a known address", async ({ page, browser }) => {
  await createWorkspace(page, `gpt@${uniqueDomain("chatgpt")}`, "GPT GmbH");
  const api = (await browser.newContext()).request;
  const reg = await api.post("/api/auth/oauth2/register", {
    data: { client_name: "ChatGPT", redirect_uris: [CHATGPT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const clientId = (await reg.json()).client_id as string;
  const resource = await mcpResource(api);
  const redirects = await catchRedirects(page, "https://chatgpt.com");
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("/api/auth/oauth2/authorize", "http://x");
  const q = { response_type: "code", client_id: clientId, redirect_uri: CHATGPT, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st4te", scope: SCOPES, resource };
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
  await page.goto(url.pathname + url.search);
  await expect(page.getByText("Bekannte Adresse von ChatGPT (OpenAI).")).toBeVisible();
  await expect(page.getByText("Nicht verifizierte Anwendung")).toHaveCount(0);
  const code = await allow(page, redirects);
  const res = await api.post("/api/auth/oauth2/token", { form: { grant_type: "authorization_code", code, redirect_uri: CHATGPT, client_id: clientId, code_verifier: verifier, resource } });
  expect(res.status(), await res.text()).toBe(200);
  expect((await rpc(api, (await res.json()).access_token, "inhouseticket_list_projects")).status()).toBe(200);
});

test("Gemini Enterprise: admin creates a client, the flow without PKCE and resource reaches /mcp", async ({ page, browser }) => {
  const path = await createWorkspace(page, `gem@${uniqueDomain("gemini")}`, "Gemini GmbH");
  await page.goto(`${path}/settings/claude`);
  await expect(page.getByRole("heading", { name: "KI-Assistenten anbinden" })).toBeVisible();
  const card = page.getByRole("region", { name: "Gemini Enterprise (Google)" });
  await expect(card).toContainText("Noch kein Client angelegt.");
  const create = card.getByRole("button", { name: "Client für Gemini Enterprise anlegen" });
  await waitForHydration(create);
  await create.click();
  const clientId = await card.getByLabel("Client-ID", { exact: true }).inputValue();
  const secret = await card.getByLabel("Client-Secret", { exact: true }).inputValue();
  expect(clientId).toBeTruthy();
  expect(secret).toBeTruthy();
  await page.reload();
  await expect(page.getByRole("region", { name: "Gemini Enterprise (Google)" })).toContainText(clientId);

  // Authorization as Gemini Enterprise does it: confidential OIDC client with a nonce, no
  // code_challenge, no resource.
  const redirects = await catchRedirects(page, "https://vertexaisearch.cloud.google.com");
  const url = new URL("/api/auth/oauth2/authorize", "http://x");
  for (const [k, v] of Object.entries({ response_type: "code", client_id: clientId, redirect_uri: GEMINI, state: "st4te", scope: SCOPES, nonce: randomBytes(12).toString("base64url") })) url.searchParams.set(k, v);
  await page.goto(url.pathname + url.search);
  await expect(page.getByText("Bekannte Adresse von Gemini Enterprise (Google).")).toBeVisible();
  const code = await allow(page, redirects);

  const api = (await browser.newContext()).request;
  const res = await api.post("/api/auth/oauth2/token", { form: { grant_type: "authorization_code", code, redirect_uri: GEMINI, client_id: clientId, client_secret: secret } });
  expect(res.status(), await res.text()).toBe(200);
  const tokens = (await res.json()) as { access_token: string; refresh_token?: string };
  const call = await rpc(api, tokens.access_token, "inhouseticket_list_projects");
  expect(call.status()).toBe(200);
  expect((await call.json()).result.structuredContent.projects).toEqual([{ key: "MKT", name: "Marketing", open_tickets: 5 }]);
  // Without the secret there is no token.
  expect((await api.post("/api/auth/oauth2/token", { form: { grant_type: "refresh_token", refresh_token: tokens.refresh_token ?? "", client_id: clientId } })).ok()).toBe(false);
  const refreshed = await api.post("/api/auth/oauth2/token", { form: { grant_type: "refresh_token", refresh_token: tokens.refresh_token ?? "", client_id: clientId, client_secret: secret } });
  expect(refreshed.status(), await refreshed.text()).toBe(200);

  // Deleting the client ends the connection at once.
  await page.goto(`${path}/settings/claude`);
  page.once("dialog", (d) => void d.accept());
  const remove = page.getByRole("button", { name: "Gemini Enterprise löschen" });
  await waitForHydration(remove);
  await remove.click();
  await expect(page.getByRole("region", { name: "Gemini Enterprise (Google)" })).toContainText("Noch kein Client angelegt.");
  expect((await rpc((await browser.newContext()).request, tokens.access_token, "inhouseticket_list_projects")).status()).toBe(401);
});

test("help page explains the org-wide setup for Claude, ChatGPT and Gemini", async ({ page }) => {
  const path = await createWorkspace(page, `hilfe@${uniqueDomain("help")}`, "Hilfe GmbH");
  await page.goto(`${path}/help`);
  await expect(page.getByRole("heading", { name: "Hilfe", level: 1 })).toBeVisible();
  await expect(page.getByText(/Einmal für die ganze Firma bereitstellen/)).toBeVisible();
  for (const name of ["Claude (claude.ai, Claude Desktop, Claude Mobile)", "ChatGPT (Business, Enterprise, Edu)", "Gemini Enterprise (Google)"]) {
    await expect(page.getByRole("region", { name })).toBeVisible();
  }
  await expect(page.getByLabel("Server-URL")).toContainText("/mcp");
});
