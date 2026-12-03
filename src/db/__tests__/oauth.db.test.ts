// MCP accepts OAuth access tokens only for its own audience (RFC 8707 resource).
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { authenticateOAuthAccessToken, deleteManagedClient, listManagedClients, markManagedClient } = await import("@/db/queries/oauth");
const { hashToken } = await import("@/lib/tokens");

const run = `o${Date.now().toString(36)}`;
const userId = `${run}-u`;
const client = `${run}-client`;
const gemini = `${run}-gemini`;
const MCP = "https://inhouseticket.test/mcp";
let workspaceId = "";
const inAnHour = () => new Date(Date.now() + 3_600_000);

beforeAll(async () => {
  await db.insert(schema.user).values({ id: userId, name: "U", email: `${userId}@firma-${run}.de` });
  const [ws] = await db.insert(schema.workspace).values({ name: "OAuth", domain: `firma-${run}.de`, slug: run }).returning({ id: schema.workspace.id });
  workspaceId = ws!.id;
  await db.insert(schema.membership).values({ workspaceId, userId });
  await db.insert(schema.oauthClient).values({ id: client, clientId: client, name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] });
  await db.insert(schema.oauthWorkspace).values({ userId, clientId: client, workspaceId });
  const token = (id: string, resources: string[] | null) => ({ id: `${run}-${id}`, token: hashToken(`${run}-${id}`), clientId: client, userId, resources, scopes: ["openid"], expiresAt: inAnHour() });
  await db.insert(schema.oauthAccessToken).values([token("mcp", [MCP]), token("other", ["https://elsewhere.test/api"]), token("none", null), token("empty", [])]);
  // Gemini Enterprise client created by an admin: sends no `resource`.
  await db.insert(schema.oauthClient).values({ id: gemini, clientId: gemini, name: "Gemini Enterprise", redirectUris: ["https://vertexaisearch.cloud.google.com/oauth-redirect"] });
  await db.insert(schema.oauthWorkspace).values({ userId, clientId: gemini, workspaceId });
  const gToken = (id: string, resources: string[] | null) => ({ id: `${run}-${id}`, token: hashToken(`${run}-${id}`), clientId: gemini, userId, resources, scopes: ["openid"], expiresAt: inAnHour() });
  await db.insert(schema.oauthAccessToken).values([gToken("g-none", null), gToken("g-other", ["https://elsewhere.test/api"])]);
});

afterAll(async () => {
  await db.delete(schema.oauthClient).where(eq(schema.oauthClient.clientId, client));
  await db.delete(schema.oauthClient).where(eq(schema.oauthClient.clientId, gemini));
  await db.delete(schema.workspace).where(eq(schema.workspace.id, workspaceId));
  await db.delete(schema.user).where(eq(schema.user.id, userId));
});

describe("authenticateOAuthAccessToken – audience", () => {
  it("accepts a token issued for the MCP resource", async () => {
    expect(await authenticateOAuthAccessToken(`${run}-mcp`, [MCP])).toEqual({ tokenId: `oauth:${run}-mcp`, userId, workspaceId });
  });

  it("accepts it among several audiences (old and new address of /mcp)", async () => {
    expect(await authenticateOAuthAccessToken(`${run}-mcp`, ["https://app.inhouseticket.test/mcp", MCP])).toEqual({ tokenId: `oauth:${run}-mcp`, userId, workspaceId });
  });

  it.each(["other", "none", "empty"])("rejects a token with audience %s", async (id) => {
    expect(await authenticateOAuthAccessToken(`${run}-${id}`, [MCP])).toBeNull();
  });
});

describe("managed clients (Gemini Enterprise)", () => {
  it("rejects its audience-less token until the client is marked as managed", async () => {
    expect(await authenticateOAuthAccessToken(`${run}-g-none`, [MCP])).toBeNull();
    await markManagedClient(gemini, workspaceId);
    expect(await authenticateOAuthAccessToken(`${run}-g-none`, [MCP])).toEqual({ tokenId: `oauth:${run}-g-none`, userId, workspaceId });
    // A token it got for another audience still does not count.
    expect(await authenticateOAuthAccessToken(`${run}-g-other`, [MCP])).toBeNull();
  });

  it("is listed and deleted only within its workspace", async () => {
    expect((await listManagedClients(workspaceId)).map((c) => c.clientId)).toEqual([gemini]);
    expect(await listManagedClients("00000000-0000-0000-0000-000000000000")).toEqual([]);
    await deleteManagedClient("00000000-0000-0000-0000-000000000000", gemini);
    expect(await listManagedClients(workspaceId)).toHaveLength(1);
    // Ordinary (dynamically registered) clients cannot be deleted this way.
    await deleteManagedClient(workspaceId, client);
    expect(await authenticateOAuthAccessToken(`${run}-mcp`, [MCP])).not.toBeNull();
    await deleteManagedClient(workspaceId, gemini);
    expect(await listManagedClients(workspaceId)).toEqual([]);
    expect(await authenticateOAuthAccessToken(`${run}-g-none`, [MCP])).toBeNull();
  });
});
