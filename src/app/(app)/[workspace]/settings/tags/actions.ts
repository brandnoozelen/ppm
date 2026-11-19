"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createLabel, deleteLabel, LabelError, listLabels, updateLabel } from "@/db/queries/labels";
import { diff, logChange } from "@/db/queries/change-log";
import { requireMember, requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { labelSchema } from "@/lib/validation/ticket";

export type LabelActionState = { error?: string; success?: string };

const ref = z.object({ workspaceId: z.uuid(), labelId: z.uuid() });

async function message(e: unknown): Promise<LabelActionState> {
  const t = await getT();
  if (e instanceof LabelError) return { error: e.code === "name_taken" ? t.labels.nameTaken : t.labels.notFound };
  throw e;
}

/** Rename and recolor (admins only: the change shows on every ticket in every project). */
export async function updateLabelAction(_: LabelActionState, formData: FormData): Promise<LabelActionState> {
  const t = await getT();
  const ids = ref.safeParse({ workspaceId: formData.get("workspaceId"), labelId: formData.get("labelId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  const data = labelSchema.safeParse({ name: formData.get("name") ?? "", color: String(formData.get("color") ?? "").toUpperCase() });
  if (!data.success) return { error: t.validation(data.error.issues[0]?.message ?? t.common.invalidInput) };
  const before = (await listLabels(ctx.workspace.id)).find((l) => l.id === ids.data.labelId);
  try {
    await updateLabel(ctx.workspace.id, ids.data.labelId, data.data);
  } catch (e) {
    return message(e);
  }
  const changed = before ? diff(before, data.data, ["name", "color"]) : {};
  if (Object.keys(changed).length) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "tag", subject: data.data.name, type: "updated", payload: { changes: changed } });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.labels.saved };
}

export async function deleteLabelAction(_: LabelActionState, formData: FormData): Promise<LabelActionState> {
  const t = await getT();
  const ids = ref.safeParse({ workspaceId: formData.get("workspaceId"), labelId: formData.get("labelId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  const before = (await listLabels(ctx.workspace.id)).find((l) => l.id === ids.data.labelId);
  try {
    await deleteLabel(ctx.workspace.id, ids.data.labelId);
  } catch (e) {
    return message(e);
  }
  if (before) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "tag", subject: before.name, type: "deleted" });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return {};
}

/** New tag – every member (as in the ticket); an existing name returns that tag. */
export async function createTagAction(_: LabelActionState, formData: FormData): Promise<LabelActionState> {
  const t = await getT();
  const ids = z.object({ workspaceId: z.uuid() }).safeParse({ workspaceId: formData.get("workspaceId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: ids.data.workspaceId });
  const data = labelSchema.safeParse({ name: formData.get("name") ?? "", color: String(formData.get("color") ?? "").toUpperCase() });
  if (!data.success) return { error: t.validation(data.error.issues[0]?.message ?? t.common.invalidInput) };
  const tag = await createLabel(ctx.workspace.id, data.data);
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.labels.created(tag.name) };
}
