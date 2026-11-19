"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createField, deleteField, FieldError, listFields, updateField } from "@/db/queries/custom-fields";
import { logChange } from "@/db/queries/change-log";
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
    await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "field", subject: field.name, type: "created", payload: { fieldType: field.type, options: field.options.map((o) => o.name) } });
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
    const before = (await listFields(ctx.workspace.id)).find((f) => f.id === fieldId);
    const field = await updateField(ctx.workspace.id, fieldId, data);
    if (before) {
      const names = (f: typeof field) => f.options.map((o) => o.name);
      const added = names(field).filter((n) => !names(before).includes(n));
      const removed = names(before).filter((n) => !names(field).includes(n));
      const payload = {
        ...(before.name !== field.name ? { name: { from: before.name, to: field.name } } : {}),
        ...(added.length ? { optionsAdded: added } : {}),
        ...(removed.length ? { optionsRemoved: removed } : {}),
        ...(JSON.stringify(before.spaceIds) !== JSON.stringify(field.spaceIds) ? { spaces: true } : {}),
        ...(JSON.stringify(before.config) !== JSON.stringify(field.config) ? { config: true } : {}),
      };
      if (Object.keys(payload).length) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "field", subject: field.name, type: "updated", payload });
    }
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
    const before = (await listFields(ctx.workspace.id)).find((f) => f.id === parsed.data.fieldId);
    await deleteField(ctx.workspace.id, parsed.data.fieldId);
    if (before) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "field", subject: before.name, type: "deleted" });
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return { ok: true, message: t.fields.saved };
  } catch (e) {
    return failure(e);
  }
}
