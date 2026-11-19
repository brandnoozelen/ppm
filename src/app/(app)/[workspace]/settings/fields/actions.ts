"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createField, deleteField, FieldError, updateField } from "@/db/queries/custom-fields";
import type { FieldDef } from "@/lib/custom-fields";
import { requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { createFieldSchema, updateFieldSchema } from "@/lib/validation/fields";

export type FieldActionResult = { ok: true; field?: FieldDef; message: string } | { ok: false; error: string };

async function failure(e: unknown): Promise<FieldActionResult> {
  const t = await getT();
  if (e instanceof FieldError) return { ok: false, error: t.fields.errors[e.code] };
  throw e;
}

/** New field (admins: a field shows in every task of its spaces). */
export async function createFieldAction(input: unknown): Promise<FieldActionResult> {
  const t = await getT();
  const parsed = createFieldSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: t.validation(parsed.error.issues[0]?.message ?? t.common.invalidInput) };
  const { workspaceId, ...data } = parsed.data;
  const ctx = await requireRole({ workspaceId }, "admin");
  if ((data.type === "select" || data.type === "multi_select") && !data.options?.length) return { ok: false, error: t.fields.errors.needs_options };
  try {
    const field = await createField(ctx.workspace.id, data);
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return { ok: true, field, message: t.fields.created(field.name) };
  } catch (e) {
    return failure(e);
  }
}

export async function updateFieldAction(input: unknown): Promise<FieldActionResult> {
  const t = await getT();
  const parsed = updateFieldSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: t.validation(parsed.error.issues[0]?.message ?? t.common.invalidInput) };
  const { workspaceId, fieldId, ...data } = parsed.data;
  const ctx = await requireRole({ workspaceId }, "admin");
  try {
    const field = await updateField(ctx.workspace.id, fieldId, data);
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return { ok: true, field, message: t.fields.saved };
  } catch (e) {
    return failure(e);
  }
}

export async function deleteFieldAction(input: unknown): Promise<FieldActionResult> {
  const t = await getT();
  const parsed = z.object({ workspaceId: z.uuid(), fieldId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: parsed.data.workspaceId }, "admin");
  try {
    await deleteField(ctx.workspace.id, parsed.data.fieldId);
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return { ok: true, message: t.fields.saved };
  } catch (e) {
    return failure(e);
  }
}
