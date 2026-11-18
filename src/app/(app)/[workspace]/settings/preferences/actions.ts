"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/db/client";
import { updatePrefs } from "@/db/queries/explorer";
import { workspace } from "@/db/schema";
import { requireMember, requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { THEME_COOKIE, THEME_MODES } from "@/lib/theme";

export type PrefsResult = { ok: true; message: string } | { ok: false; error: string };

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((v) => v.toLowerCase());
const colorsSchema = z.object({ accent: hex, rail: hex, sidebar: hex, content: hex }).nullable();
const ref = z.object({ workspaceId: z.uuid() });

/** Light/dark per device: a cookie the root layout reads; "system" removes it. */
export async function setThemeModeAction(mode: string): Promise<void> {
  const parsed = z.enum(THEME_MODES as [string, ...string[]]).safeParse(mode);
  if (!parsed.success) return;
  const jar = await cookies();
  if (parsed.data === "system") jar.delete(THEME_COOKIE);
  else jar.set(THEME_COOKIE, parsed.data, { path: "/", maxAge: 365 * 24 * 60 * 60, sameSite: "lax", httpOnly: false, secure: process.env.NODE_ENV === "production" });
}

/** Own colors (null = back to the workspace default). */
export async function saveColorsAction(input: { workspaceId: string; colors: unknown }): Promise<PrefsResult> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: ref.parse(input).workspaceId });
  const colors = colorsSchema.safeParse(input.colors);
  if (!colors.success) return { ok: false, error: t.common.invalidInput };
  await updatePrefs(ctx.workspace.id, ctx.user.id, { themeColors: colors.data });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { ok: true, message: t.preferences.saved };
}

/** Default for everybody without own colors – admins only. */
export async function saveWorkspaceColorsAction(input: { workspaceId: string; colors: unknown }): Promise<PrefsResult> {
  const t = await getT();
  const ctx = await requireRole({ workspaceId: ref.parse(input).workspaceId }, "admin");
  const colors = colorsSchema.safeParse(input.colors);
  if (!colors.success) return { ok: false, error: t.common.invalidInput };
  await db.update(workspace).set({ themeColors: colors.data }).where(eq(workspace.id, ctx.workspace.id));
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { ok: true, message: t.preferences.savedDefault };
}
