import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createTicket, deleteTicket, getTicket, mergeTickets, TicketError, updateTicket, type TicketRow } from "@/db/queries/tickets";
import { json, jsonError } from "@/lib/api";
import { getT } from "@/lib/i18n/server";
import { bulkPatchSchema, createTicketSchema, ticketPatchSchema } from "@/lib/validation/ticket";

// Shared by the ticket route handlers. Route handlers instead of server actions on purpose:
// Next.js runs server actions one at a time per page, so quick successive edits queued up and
// could be lost on navigation. fetch() requests run in parallel; row locks keep them consistent.

type Ctx = { user: { id: string }; workspace: { id: string; slug: string } };

const MAX_BULK = 200;

async function ticketError(e: unknown) {
  if (e instanceof TicketError) return jsonError(e.code === "not_found" ? 404 : 422, e.code, (await getT()).tickets.errors[e.code]);
  throw e;
}

const actor = (ctx: Ctx) => ({ userId: ctx.user.id, workspaceId: ctx.workspace.id });

export async function handleCreate(ctx: Ctx, projectId: string, body: unknown) {
  const t = await getT();
  const parsed = createTicketSchema.safeParse({ ...(body as object), workspaceId: ctx.workspace.id, projectId });
  if (!parsed.success) return jsonError(400, "invalid_input", t.validation(parsed.error.issues[0]?.message ?? t.common.invalidInput));
  const { projectId: pid, title, statusId, priority, assigneeId, extraAssigneeIds, startDate, dueDate, type, parentId, listId } = parsed.data;
  try {
    const row = await createTicket(actor(ctx), { projectId: pid, title, statusId, priority, assigneeId, extraAssigneeIds, startDate, dueDate, type, parentId, listId });
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return json<TicketRow>(row);
  } catch (e) {
    return ticketError(e);
  }
}

export async function handleUpdate(ctx: Ctx, ticketId: string, body: unknown) {
  const t = await getT();
  const patch = ticketPatchSchema.safeParse(body);
  if (!patch.success) return jsonError(400, "invalid_input", t.validation(patch.error.issues[0]?.message ?? t.common.invalidInput));
  try {
    const row = await updateTicket(actor(ctx), ticketId, patch.data);
    if (patch.data.statusId) revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return json<TicketRow>(row);
  } catch (e) {
    return ticketError(e);
  }
}

export async function handleBulk(ctx: Ctx, body: unknown) {
  const t = await getT();
  const input = z.object({ ticketIds: z.array(z.uuid()).min(1).max(MAX_BULK), patch: z.unknown() }).safeParse(body);
  if (!input.success) return jsonError(400, "invalid_input", t.common.invalidInput);
  const patch = bulkPatchSchema.safeParse(input.data.patch);
  if (!patch.success) return jsonError(400, "invalid_input", t.validation(patch.error.issues[0]?.message ?? t.common.invalidInput));
  try {
    const rows: TicketRow[] = [];
    const { addLabelId, removeLabelId, addListId, ...rest } = patch.data;
    for (const id of new Set(input.data.ticketIds)) {
      if (addListId) {
        const current = await getTicket(ctx.workspace.id, id);
        if (!current) throw new TicketError("not_found");
        rows.push(await updateTicket(actor(ctx), id, { extraListIds: [...new Set([...current.extraListIds, addListId])] }));
      } else if (addLabelId || removeLabelId) {
        // One tag more or less; each task keeps its other tags.
        const current = await getTicket(ctx.workspace.id, id);
        if (!current) throw new TicketError("not_found");
        const labelIds = addLabelId ? [...new Set([...current.labelIds, addLabelId])] : current.labelIds.filter((l) => l !== removeLabelId);
        rows.push(await updateTicket(actor(ctx), id, { labelIds }));
      } else rows.push(await updateTicket(actor(ctx), id, rest));
    }
    if (patch.data.statusId) revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return json(rows);
  } catch (e) {
    return ticketError(e);
  }
}

const bulkIds = z.object({ ticketIds: z.array(z.uuid()).min(1).max(MAX_BULK) });

/** Deletes the selected tasks (their subtasks go with them, migration 0015). */
export async function handleBulkDelete(ctx: Ctx, body: unknown) {
  const t = await getT();
  const input = bulkIds.safeParse(body);
  if (!input.success) return jsonError(400, "invalid_input", t.common.invalidInput);
  const deleted: string[] = [];
  for (const id of new Set(input.data.ticketIds)) if (await deleteTicket(actor(ctx), id)) deleted.push(id);
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return json({ deleted });
}

/**
 * Copies the selected tasks next to the originals: title, description, status, priority, people,
 * dates, list, parent, tags and custom fields. Checklist, comments, attachments and subtask tickets
 * stay with the original.
 */
export async function handleBulkDuplicate(ctx: Ctx, body: unknown) {
  const t = await getT();
  const input = bulkIds.safeParse(body);
  if (!input.success) return jsonError(400, "invalid_input", t.common.invalidInput);
  try {
    const rows: TicketRow[] = [];
    for (const id of new Set(input.data.ticketIds)) {
      const src = await getTicket(ctx.workspace.id, id);
      if (!src) throw new TicketError("not_found");
      const copy = await createTicket(actor(ctx), {
        projectId: src.projectId,
        title: src.title,
        statusId: src.statusId,
        priority: src.priority,
        assigneeId: src.assigneeId,
        extraAssigneeIds: src.extraAssigneeIds,
        startDate: src.startDate,
        dueDate: src.dueDate,
        type: src.type,
        parentId: src.parentId,
        listId: src.listId,
      });
      const rest = {
        ...(src.description ? { description: src.description } : {}),
        ...(src.dueDate && src.dueTime ? { dueTime: src.dueTime } : {}),
        ...(src.labelIds.length ? { labelIds: src.labelIds } : {}),
        ...(src.extraListIds.length ? { extraListIds: src.extraListIds } : {}),
        ...(Object.keys(src.fields).length ? { fields: src.fields } : {}),
      };
      rows.push(Object.keys(rest).length ? await updateTicket(actor(ctx), copy.id, rest) : copy);
    }
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return json(rows);
  } catch (e) {
    return ticketError(e);
  }
}

/** "Zusammenführen" (Sprint 12): the selected tasks go into `targetId` and are deleted. */
export async function handleBulkMerge(ctx: Ctx, body: unknown) {
  const t = await getT();
  const input = z.object({ targetId: z.uuid(), ticketIds: z.array(z.uuid()).min(1).max(MAX_BULK) }).safeParse(body);
  if (!input.success) return jsonError(400, "invalid_input", t.common.invalidInput);
  try {
    const row = await mergeTickets(actor(ctx), input.data.targetId, input.data.ticketIds);
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return json(row);
  } catch (e) {
    return ticketError(e);
  }
}
