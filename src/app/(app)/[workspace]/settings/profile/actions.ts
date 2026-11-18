"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { avatarKeyOf, avatarOwnerExists, dropAvatarFile } from "@/db/queries/profile";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema";
import { requireMember } from "@/lib/authz";
import { avatarFileExists } from "@/lib/file-store";
import { getT } from "@/lib/i18n/server";
import { MAX_NAME } from "@/lib/limits";

export type ProfileState = { error?: string; success?: string };

const workspaceRef = z.object({ workspaceId: z.uuid() });
const nameSchema = z.string().trim().min(1, "Bitte einen Namen eingeben.").max(MAX_NAME, `Höchstens ${MAX_NAME} Zeichen.`);

/** Pages read name and picture fresh from the database (requireMember), not from the cached session. */
async function updateUser(userId: string, set: { name?: string; image?: string | null }) {
  await db.update(user).set({ ...set, updatedAt: new Date() }).where(eq(user.id, userId));
}

export async function updateNameAction(_: ProfileState, formData: FormData): Promise<ProfileState> {
  const t = await getT();
  const { workspaceId } = workspaceRef.parse({ workspaceId: formData.get("workspaceId") });
  const ctx = await requireMember({ workspaceId });
  const name = nameSchema.safeParse(formData.get("name") ?? "");
  if (!name.success) return { error: t.validation(name.error.issues[0]?.message ?? t.common.invalidInput) };
  await updateUser(ctx.user.id, { name: name.data });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.profile.saved };
}

/** Takes a picture uploaded via /api/w/…/me/avatar – only a fresh one nobody shows yet. */
export async function setAvatarAction(input: { workspaceId: string; url: string }): Promise<ProfileState> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: workspaceRef.parse(input).workspaceId });
  const key = avatarKeyOf(input.url);
  if (!key || (await avatarOwnerExists(key)) || !(await avatarFileExists(key))) return { error: t.profile.errors.failed };
  const previous = ctx.user.image;
  await updateUser(ctx.user.id, { image: input.url });
  await dropAvatarFile(previous);
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.profile.saved };
}

export async function removeAvatarAction(input: { workspaceId: string }): Promise<ProfileState> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: workspaceRef.parse(input).workspaceId });
  const previous = ctx.user.image;
  await updateUser(ctx.user.id, { image: null });
  await dropAvatarFile(previous);
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.profile.saved };
}
