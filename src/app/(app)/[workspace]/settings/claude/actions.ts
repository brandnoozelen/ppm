"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { createApiToken, MAX_TOKENS_PER_USER, revokeApiToken } from "@/db/queries/api-tokens";
import { deleteManagedClient, listManagedClients, markManagedClient, revokeOAuthConnection } from "@/db/queries/oauth";
import { auth } from "@/lib/auth";
import { requireMember, requireRole } from "@/lib/authz";
import { MAX_MANAGED_CLIENTS_PER_WORKSPACE } from "@/lib/limits";
import { GEMINI_ENTERPRISE_REDIRECT } from "@/lib/oauth-client-trust";
import { getT } from "@/lib/i18n/server";
import { resolveExpiry } from "@/lib/token-expiry";
import { todayInBerlin } from "@/components/tickets/list-model";

export type TokenState = { error?: string; token?: string };

const createSchema = z.object({ workspaceId: z.uuid(), name: z.string().trim().min(1).max(60) });
const revokeSchema = z.object({ workspaceId: z.uuid(), tokenId: z.uuid() });
const path = (slug: string) => `/${slug}/settings/claude`;

export async function createTokenAction(_: TokenState, formData: FormData): Promise<TokenState> {
  const t = await getT();
  const parsed = createSchema.safeParse({ workspaceId: formData.get("workspaceId"), name: formData.get("name") ?? "" });
  if (!parsed.success) return { error: t.claude.nameInvalid };
  const expiry = resolveExpiry(String(formData.get("expiry") ?? ""), (formData.get("expiryDate") as string | null) || null, todayInBerlin());
  if (!expiry.ok) return { error: t.claude.expiryInvalid };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  const res = await createApiToken(ctx.workspace.id, ctx.user.id, parsed.data.name, expiry.expiresAt);
  if ("error" in res) return { error: t.claude.limit(MAX_TOKENS_PER_USER) };
  revalidatePath(path(ctx.workspace.slug));
  return { token: res.token };
}

export async function revokeTokenAction(formData: FormData) {
  const parsed = revokeSchema.safeParse({ workspaceId: formData.get("workspaceId"), tokenId: formData.get("tokenId") });
  if (!parsed.success) return;
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await revokeApiToken(ctx.workspace.id, ctx.user.id, parsed.data.tokenId);
  revalidatePath(path(ctx.workspace.slug));
}

const disconnectSchema = z.object({ workspaceId: z.uuid(), clientId: z.string().min(1).max(200) });

export async function disconnectAppAction(formData: FormData) {
  const parsed = disconnectSchema.safeParse({ workspaceId: formData.get("workspaceId"), clientId: formData.get("clientId") });
  if (!parsed.success) return;
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await revokeOAuthConnection(ctx.workspace.id, ctx.user.id, parsed.data.clientId);
  revalidatePath(path(ctx.workspace.slug));
}

export type ManagedClientState = { error?: string; clientId?: string; clientSecret?: string };

const workspaceOnly = z.object({ workspaceId: z.uuid() });

/**
 * Gemini Enterprise registers no client itself: an admin creates one here (confidential, fixed
 * redirect to Google, no PKCE – Gemini sends none) and enters ID and secret there. The secret is
 * shown once; the provider stores only its hash.
 */
export async function createGeminiClientAction(_: ManagedClientState, formData: FormData): Promise<ManagedClientState> {
  const t = await getT();
  const parsed = workspaceOnly.safeParse({ workspaceId: formData.get("workspaceId") });
  if (!parsed.success) return { error: t.ai.gemini.failed };
  const ctx = await requireRole({ workspaceId: parsed.data.workspaceId }, "admin");
  if ((await listManagedClients(ctx.workspace.id)).length >= MAX_MANAGED_CLIENTS_PER_WORKSPACE) return { error: t.ai.gemini.limit(MAX_MANAGED_CLIENTS_PER_WORKSPACE) };
  try {
    const created = await auth.api.adminCreateOAuthClient({
      headers: await headers(),
      body: {
        client_name: t.ai.gemini.clientName,
        redirect_uris: [GEMINI_ENTERPRISE_REDIRECT],
        token_endpoint_auth_method: "client_secret_post",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "openid profile email offline_access",
        require_pkce: false,
      },
    });
    if (!created.client_id || !created.client_secret) return { error: t.ai.gemini.failed };
    await markManagedClient(created.client_id, ctx.workspace.id);
    revalidatePath(path(ctx.workspace.slug));
    return { clientId: created.client_id, clientSecret: created.client_secret };
  } catch (e) {
    console.error("gemini client failed", e instanceof Error ? e.message : e);
    return { error: t.ai.gemini.failed };
  }
}

const deleteClientSchema = z.object({ workspaceId: z.uuid(), clientId: z.string().min(1).max(200) });

export async function deleteGeminiClientAction(formData: FormData) {
  const parsed = deleteClientSchema.safeParse({ workspaceId: formData.get("workspaceId"), clientId: formData.get("clientId") });
  if (!parsed.success) return;
  const ctx = await requireRole({ workspaceId: parsed.data.workspaceId }, "admin");
  await deleteManagedClient(ctx.workspace.id, parsed.data.clientId);
  revalidatePath(path(ctx.workspace.slug));
}
