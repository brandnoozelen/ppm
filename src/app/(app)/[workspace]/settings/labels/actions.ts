"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { deleteLabel, LabelError, updateLabel } from "@/db/queries/labels";
import { requireRole } from "@/lib/authz";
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
  try {
    await updateLabel(ctx.workspace.id, ids.data.labelId, data.data);
  } catch (e) {
    return message(e);
  }
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.labels.saved };
}

export async function deleteLabelAction(_: LabelActionState, formData: FormData): Promise<LabelActionState> {
  const t = await getT();
  const ids = ref.safeParse({ workspaceId: formData.get("workspaceId"), labelId: formData.get("labelId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  try {
    await deleteLabel(ctx.workspace.id, ids.data.labelId);
  } catch (e) {
    return message(e);
  }
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return {};
}
