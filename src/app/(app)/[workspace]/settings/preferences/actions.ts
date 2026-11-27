"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { updatePrefs } from "@/db/queries/explorer";
import { workspace } from "@/db/schema";
import { requireMember, requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { setNotificationPrefs } from "@/db/queries/notifications";
import { EMAIL_MODES, NOTIFICATION_TYPES } from "@/lib/notification-prefs";

export type PrefsResult = { ok: true; message: string } | { ok: false; error: string };

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((v) => v.toLowerCase());
const colorsSchema = z.object({ accent: hex, rail: hex, sidebar: hex, content: hex }).nullable();
const ref = z.object({ workspaceId: z.uuid() });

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

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const notificationsSchema = z.object({
  email: z.enum(EMAIL_MODES),
  desktop: z.boolean(),
  quiet: z.object({ start: time, end: time }).nullable(),
  muted: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length).default([]),
});

/** E-mail mode, browser notifications and the daily quiet time (ADR 015). */
export async function saveNotificationsAction(input: { workspaceId: string; prefs: unknown }): Promise<PrefsResult> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: ref.parse(input).workspaceId });
  const parsed = notificationsSchema.safeParse(input.prefs);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const { email, desktop, quiet, muted } = parsed.data;
  await setNotificationPrefs(ctx.workspace.id, ctx.user.id, { email, desktop, quietStart: quiet?.start ?? null, quietEnd: quiet?.end ?? null, muted: [...new Set(muted)] });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { ok: true, message: t.preferences.saved };
}
