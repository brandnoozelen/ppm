"use server";

import { z } from "zod";
import { createLabel, type LabelRow } from "@/db/queries/labels";
import { convertChecklistItem, TicketError, type TicketRow } from "@/db/queries/tickets";
import {
  createComment,
  createSubtask,
  deleteAttachment,
  deleteComment,
  deleteSubtask,
  PartError,
  toggleReaction,
  updateComment,
  updateSubtask,
  type CommentRow,
  type SubtaskRow,
} from "@/db/queries/ticket-parts";
import { hasRole, requireMember } from "@/lib/authz";
import { listProjectsBasic } from "@/db/queries/projects";
import { listStructure } from "@/db/queries/lists";
import { MAX_COMMENT } from "@/lib/limits";
import { getT } from "@/lib/i18n/server";
import { labelSchema, ticketTitleSchema } from "@/lib/validation/ticket";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function fail(e: unknown): Promise<{ ok: false; error: string }> {
  const t = await getT();
  if (e instanceof TicketError) return { ok: false, error: t.tickets.errors[e.code] };
  if (e instanceof PartError) return { ok: false, error: t.parts.errors[e.code] };
  throw e;
}

async function issue(error: z.ZodError): Promise<{ ok: false; error: string }> {
  const t = await getT();
  return { ok: false, error: t.validation(error.issues[0]?.message ?? t.common.invalidInput) };
}

/** Labels belong to the whole workspace (ADR 010); a name that exists returns that label. */
export async function createLabelAction(input: { workspaceId: string; name: string; color: string }): Promise<ActionResult<LabelRow>> {
  const ids = z.object({ workspaceId: z.uuid() }).safeParse(input);
  if (!ids.success) return issue(ids.error);
  const data = labelSchema.safeParse(input);
  if (!data.success) return issue(data.error);
  const ctx = await requireMember({ workspaceId: ids.data.workspaceId });
  try {
    return { ok: true, data: await createLabel(ctx.workspace.id, data.data) };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------



export async function createSubtaskAction(input: { workspaceId: string; ticketId: string; title: string }): Promise<ActionResult<SubtaskRow>> {
  const parsed = z.object({ workspaceId: z.uuid(), ticketId: z.uuid(), title: ticketTitleSchema }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    return { ok: true, data: await createSubtask({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.ticketId, parsed.data.title) };
  } catch (e) {
    return fail(e);
  }
}

export async function updateSubtaskAction(input: { workspaceId: string; subtaskId: string; title?: string; done?: boolean }): Promise<ActionResult<SubtaskRow>> {
  const parsed = z.object({ workspaceId: z.uuid(), subtaskId: z.uuid(), title: ticketTitleSchema.optional(), done: z.boolean().optional() }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  const { title, done } = parsed.data;
  try {
    return { ok: true, data: await updateSubtask({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.subtaskId, { ...(title !== undefined ? { title } : {}), ...(done !== undefined ? { done } : {}) }) };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSubtaskAction(input: { workspaceId: string; subtaskId: string }): Promise<ActionResult<null>> {
  const parsed = z.object({ workspaceId: z.uuid(), subtaskId: z.uuid() }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    await deleteSubtask({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.subtaskId);
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

/** "In Unteraufgabe umwandeln": checklist item → ticket of type subtask under the same ticket. */
export async function convertChecklistItemAction(input: { workspaceId: string; subtaskId: string }): Promise<ActionResult<TicketRow>> {
  const parsed = z.object({ workspaceId: z.uuid(), subtaskId: z.uuid() }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    return { ok: true, data: await convertChecklistItem({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.subtaskId) };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------------
// Attachments (upload goes through the route handler – it needs the raw file)
// ---------------------------------------------------------------------------

export async function deleteAttachmentAction(input: { workspaceId: string; attachmentId: string }): Promise<ActionResult<null>> {
  const parsed = z.object({ workspaceId: z.uuid(), attachmentId: z.uuid() }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    await deleteAttachment({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.attachmentId, hasRole(ctx, "admin"));
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

const commentBody = z.string().trim().min(1, "Bitte einen Kommentar eingeben.").max(MAX_COMMENT, `Höchstens ${MAX_COMMENT} Zeichen.`);

export async function createCommentAction(input: { workspaceId: string; ticketId: string; body: string; parentId?: string | null; attachmentIds?: string[] }): Promise<ActionResult<CommentRow>> {
  // Text may be empty when files come along (they are the comment then, feedback 2026-12-03).
  const parsed = z
    .object({ workspaceId: z.uuid(), ticketId: z.uuid(), body: z.string().trim().max(MAX_COMMENT, `Höchstens ${MAX_COMMENT} Zeichen.`), parentId: z.uuid().nullish(), attachmentIds: z.array(z.uuid()).max(10).optional() })
    .refine((v) => v.body.length > 0 || (v.attachmentIds?.length ?? 0) > 0, { message: "Bitte einen Kommentar eingeben.", path: ["body"] })
    .safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    return { ok: true, data: await createComment({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.ticketId, parsed.data.body, parsed.data.parentId ?? null, parsed.data.attachmentIds ?? []) };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCommentAction(input: { workspaceId: string; commentId: string; body: string }): Promise<ActionResult<null>> {
  const parsed = z.object({ workspaceId: z.uuid(), commentId: z.uuid(), body: commentBody }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    await updateComment({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.commentId, parsed.data.body);
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCommentAction(input: { workspaceId: string; commentId: string }): Promise<ActionResult<null>> {
  const parsed = z.object({ workspaceId: z.uuid(), commentId: z.uuid() }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    await deleteComment({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.commentId, hasRole(ctx, "admin"));
    return { ok: true, data: null };
  } catch (e) {
    return fail(e);
  }
}

export type MoveTarget = { id: string; name: string; key: string; lists: Array<{ id: string; name: string; folder: string | null }> };

/** Spaces (shared, not archived) and their lists for "In anderen Space verschieben" (Sprint 11d). */
export async function moveTargetsAction(input: { workspaceId: string }): Promise<ActionResult<MoveTarget[]>> {
  try {
    const ctx = await requireMember({ workspaceId: z.uuid().parse(input.workspaceId) });
    const [projects, structure] = await Promise.all([listProjectsBasic(ctx.workspace.id), listStructure(ctx.workspace.id)]);
    const folderName = new Map(structure.folders.map((f) => [f.id, f.name]));
    return {
      ok: true,
      data: projects
        .filter((p) => !p.archived)
        .map((p) => ({
          id: p.id,
          name: p.name,
          key: p.key,
          lists: structure.lists.filter((l) => l.projectId === p.id).map((l) => ({ id: l.id, name: l.name, folder: l.folderId ? (folderName.get(l.folderId) ?? null) : null })),
        })),
    };
  } catch (e) {
    return fail(e);
  }
}

/** Adds or removes the person's emoji reaction on a comment (Sprint 11e). */
export async function toggleReactionAction(input: { workspaceId: string; commentId: string; emoji: string }): Promise<ActionResult<CommentRow>> {
  const parsed = z.object({ workspaceId: z.uuid(), commentId: z.uuid(), emoji: z.string().max(16) }).safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  try {
    return { ok: true, data: await toggleReaction({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.commentId, parsed.data.emoji) };
  } catch (e) {
    return fail(e);
  }
}
