import "server-only";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { membership, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, oauthWorkspace, workspace } from "@/db/schema";
import { hashToken } from "@/lib/tokens";
import type { TokenActor } from "./api-tokens";

/** Marks OAuth clients a workspace admin created in the settings (Gemini Enterprise). */
export const MANAGED_CLIENT_SOFTWARE_ID = "inhouseticket:managed-mcp";

// OAuth connections (claude.ai connectors). Tokens are bound to a person; the workspace comes from
// the choice on the consent page. Membership and workspace lock are checked on every call.

export async function authenticateOAuthAccessToken(raw: string, resources: readonly string[]): Promise<TokenActor | null> {
  if (raw.length > 200) return null;
  const now = new Date();
  const [row] = await db
    .select({ id: oauthAccessToken.id, userId: oauthAccessToken.userId, clientId: oauthAccessToken.clientId, resources: oauthAccessToken.resources, workspaceId: oauthWorkspace.workspaceId, softwareId: oauthClient.softwareId })
    .from(oauthAccessToken)
    .innerJoin(oauthWorkspace, and(eq(oauthWorkspace.userId, oauthAccessToken.userId), eq(oauthWorkspace.clientId, oauthAccessToken.clientId)))
    .innerJoin(membership, and(eq(membership.userId, oauthWorkspace.userId), eq(membership.workspaceId, oauthWorkspace.workspaceId), eq(membership.status, "active")))
    .innerJoin(workspace, and(eq(workspace.id, oauthWorkspace.workspaceId), isNull(workspace.lockedAt)))
    .innerJoin(oauthClient, and(eq(oauthClient.clientId, oauthAccessToken.clientId), eq(oauthClient.disabled, false)))
    .where(and(eq(oauthAccessToken.token, hashToken(raw)), isNull(oauthAccessToken.revoked), gt(oauthAccessToken.expiresAt, now)))
    .limit(1);
  if (!row?.userId) return null;
  // Audience: only tokens issued for one of these resources. A token without one (no RFC 8707
  // `resource` in the request) is not valid here either; older rows were backfilled (migration 0010).
  // Exception: clients an admin created for one platform (Gemini Enterprise) exist only for /mcp, and
  // that platform sends no `resource` – their audience is fixed by the client itself.
  const managed = row.softwareId === MANAGED_CLIENT_SOFTWARE_ID && !row.resources?.length;
  if (!managed && !resources.some((r) => row.resources?.includes(r))) return null;
  return { tokenId: `oauth:${row.id}`, userId: row.userId, workspaceId: row.workspaceId };
}

/** Stores which workspace a client may act in for this person (consent page). */
export async function setOAuthWorkspace(userId: string, clientId: string, workspaceId: string) {
  await db
    .insert(oauthWorkspace)
    .values({ userId, clientId, workspaceId })
    .onConflictDoUpdate({ target: [oauthWorkspace.userId, oauthWorkspace.clientId], set: { workspaceId } });
}

export type OAuthConnection = { clientId: string; name: string; createdAt: string };

/** Connected apps for the settings page: clients this person granted access to in this workspace. */
export async function listOAuthConnections(workspaceId: string, userId: string): Promise<OAuthConnection[]> {
  const rows = await db
    .select({ clientId: oauthWorkspace.clientId, name: oauthClient.name, createdAt: oauthWorkspace.createdAt })
    .from(oauthWorkspace)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthWorkspace.clientId))
    .where(and(eq(oauthWorkspace.workspaceId, workspaceId), eq(oauthWorkspace.userId, userId)))
    .orderBy(asc(oauthWorkspace.createdAt));
  return rows.map((r) => ({ clientId: r.clientId, name: r.name || "Unbenannte App", createdAt: r.createdAt.toISOString() }));
}

/** Disconnects a client: consent, all its tokens for this person and the workspace choice. */
export async function revokeOAuthConnection(workspaceId: string, userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    const [choice] = await tx
      .select({ clientId: oauthWorkspace.clientId })
      .from(oauthWorkspace)
      .where(and(eq(oauthWorkspace.workspaceId, workspaceId), eq(oauthWorkspace.userId, userId), eq(oauthWorkspace.clientId, clientId)));
    if (!choice) return;
    await tx.delete(oauthAccessToken).where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)));
    await tx.delete(oauthRefreshToken).where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)));
    await tx.delete(oauthConsent).where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
    await tx.delete(oauthWorkspace).where(and(eq(oauthWorkspace.userId, userId), eq(oauthWorkspace.clientId, clientId)));
  });
}

/** Client name and registered redirect URIs for the consent page. */
export async function findOAuthClient(clientId: string): Promise<{ name: string; redirectUris: string[] } | null> {
  const [row] = await db
    .select({ name: oauthClient.name, redirectUris: oauthClient.redirectUris })
    .from(oauthClient)
    .where(and(eq(oauthClient.clientId, clientId), eq(oauthClient.disabled, false)))
    .limit(1);
  return row ? { name: row.name || "Unbenannte App", redirectUris: row.redirectUris } : null;
}

export type ManagedClient = { clientId: string; name: string; createdAt: string };

/**
 * After the provider created a client (with its secret hash): ties it to the workspace and marks it
 * as managed, so the settings can list and remove it and /mcp accepts its tokens.
 */
export async function markManagedClient(clientId: string, workspaceId: string) {
  await db.update(oauthClient).set({ referenceId: workspaceId, softwareId: MANAGED_CLIENT_SOFTWARE_ID }).where(eq(oauthClient.clientId, clientId));
}

/** Clients the admins of this workspace created (settings → API & KI). */
export async function listManagedClients(workspaceId: string): Promise<ManagedClient[]> {
  const rows = await db
    .select({ clientId: oauthClient.clientId, name: oauthClient.name, createdAt: oauthClient.createdAt })
    .from(oauthClient)
    .where(and(eq(oauthClient.referenceId, workspaceId), eq(oauthClient.softwareId, MANAGED_CLIENT_SOFTWARE_ID)))
    .orderBy(asc(oauthClient.createdAt));
  return rows.map((r) => ({ clientId: r.clientId, name: r.name || "Unbenannte App", createdAt: (r.createdAt ?? new Date()).toISOString() }));
}

/** Deletes a managed client of this workspace; its tokens, consents and workspace choices go with it. */
export async function deleteManagedClient(workspaceId: string, clientId: string) {
  await db.transaction(async (tx) => {
    const where = and(eq(oauthClient.clientId, clientId), eq(oauthClient.referenceId, workspaceId), eq(oauthClient.softwareId, MANAGED_CLIENT_SOFTWARE_ID));
    const [row] = await tx.select({ clientId: oauthClient.clientId }).from(oauthClient).where(where);
    if (!row) return;
    await tx.delete(oauthWorkspace).where(eq(oauthWorkspace.clientId, clientId));
    await tx.delete(oauthClient).where(where);
  });
}
