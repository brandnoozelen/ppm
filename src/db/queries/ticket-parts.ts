import "server-only";
import { and, asc, count, eq, inArray, isNull, ne } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { isReaction, REACTIONS } from "@/lib/reactions";
import { activity, attachment, comment, commentReaction, membership, notification, subtask, ticket, user } from "@/db/schema";
import type { Actor } from "@/db/queries/tickets";
import { asLimitError, type Tx } from "@/db/queries/workspaces";
import { keyBetween } from "@/lib/fractional";
import { classifyFile } from "@/lib/file-types";
import { discard, freeDiskBytes, openFile, place, receive, removeFile, sweepOrphans } from "@/lib/file-store";
import { MAX_ATTACHMENTS_PER_TICKET, MAX_FILE_BYTES, MIN_FREE_DISK_BYTES, MAX_SUBTASKS } from "@/lib/limits";
import { mentionedUserIds } from "@/lib/markdown";
import { canSeeTicket, ticketOwner, ticketVisibleTo } from "@/db/queries/privacy";

// Subtasks, attachments and comments – always scoped to the actor's workspace.

export class PartError extends Error {
  constructor(
    public readonly code: "not_found" | "max_subtasks" | "max_attachments" | "too_large" | "invalid_image" | "type_not_allowed" | "disk_full" | "forbidden" | "empty_comment",
  ) {
    super(code);
  }
}

/** The task exists in the workspace and is not someone else's personal list (ADR 023). */
async function ticketInWorkspace(tx: Tx | typeof db, actor: Actor, ticketId: string) {
  if (!(await canSeeTicket(tx, actor.workspaceId, actor.userId, ticketId))) throw new PartError("not_found");
}

async function log(tx: Tx, actor: Actor, ticketId: string, type: string, payload: Record<string, unknown>) {
  await tx.insert(activity).values({ workspaceId: actor.workspaceId, ticketId, actorId: actor.userId, type, payload, via: actor.via ?? "web" });
}

const touch = (tx: Tx, ticketId: string) => tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, ticketId));

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------

export type SubtaskRow = { id: string; title: string; done: boolean; sort: string };

export async function listSubtasks(workspaceId: string, ticketId: string): Promise<SubtaskRow[]> {
  return db
    .select({ id: subtask.id, title: subtask.title, done: subtask.done, sort: subtask.sort })
    .from(subtask)
    .where(and(eq(subtask.workspaceId, workspaceId), eq(subtask.ticketId, ticketId)))
    .orderBy(asc(subtask.sort));
}

export async function createSubtask(actor: Actor, ticketId: string, title: string): Promise<SubtaskRow> {
  try {
    return await db.transaction(async (tx) => {
      await ticketInWorkspace(tx, actor, ticketId);
      const existing = await tx.select({ sort: subtask.sort }).from(subtask).where(eq(subtask.ticketId, ticketId)).orderBy(asc(subtask.sort));
      if (existing.length >= MAX_SUBTASKS) throw new PartError("max_subtasks");
      const [row] = await tx
        .insert(subtask)
        .values({ workspaceId: actor.workspaceId, ticketId, title, sort: keyBetween(existing.at(-1)?.sort ?? null, null) })
        .returning({ id: subtask.id, title: subtask.title, done: subtask.done, sort: subtask.sort });
      await log(tx, actor, ticketId, "subtask_added", { title });
      await touch(tx, ticketId);
      return row!;
    });
  } catch (e) {
    if (asLimitError(e)?.code === "max_subtasks") throw new PartError("max_subtasks");
    throw e;
  }
}

export async function updateSubtask(actor: Actor, subtaskId: string, patch: { title?: string; done?: boolean }): Promise<SubtaskRow> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(subtask)
      .where(and(eq(subtask.id, subtaskId), eq(subtask.workspaceId, actor.workspaceId)))
      .for("update")
      .limit(1);
    if (!current) throw new PartError("not_found");
    await ticketInWorkspace(tx, actor, current.ticketId);
    const [row] = await tx
      .update(subtask)
      .set(patch)
      .where(eq(subtask.id, subtaskId))
      .returning({ id: subtask.id, title: subtask.title, done: subtask.done, sort: subtask.sort });
    if (patch.done !== undefined && patch.done !== current.done) {
      await log(tx, actor, current.ticketId, patch.done ? "subtask_done" : "subtask_reopened", { title: row!.title });
    }
    await touch(tx, current.ticketId);
    return row!;
  });
}

export async function deleteSubtask(actor: Actor, subtaskId: string) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(subtask).where(and(eq(subtask.id, subtaskId), eq(subtask.workspaceId, actor.workspaceId))).limit(1);
    if (!current) throw new PartError("not_found");
    await ticketInWorkspace(tx, actor, current.ticketId);
    await tx.delete(subtask).where(eq(subtask.id, subtaskId));
    await log(tx, actor, current.ticketId, "subtask_removed", { title: current.title });
    await touch(tx, current.ticketId);
  });
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

export type AttachmentRow = { id: string; key: string; fileName: string; mime: string; bytes: number; width: number | null; height: number | null; createdAt: string; uploadedBy: string; commentId: string | null };

export async function listAttachments(workspaceId: string, ticketId: string, executor: Tx | typeof db = db): Promise<AttachmentRow[]> {
  const rows = await executor
    .select({
      id: attachment.id,
      key: attachment.key,
      fileName: attachment.fileName,
      mime: attachment.mime,
      bytes: attachment.bytes,
      width: attachment.width,
      height: attachment.height,
      createdAt: attachment.createdAt,
      uploadedBy: attachment.uploadedBy,
      commentId: attachment.commentId,
    })
    .from(attachment)
    .where(and(eq(attachment.workspaceId, workspaceId), eq(attachment.ticketId, ticketId)))
    .orderBy(asc(attachment.createdAt));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/**
 * Stores one file (ADR 012): streamed to disk with the size limit, type decided by its bytes and
 * extension (src/lib/file-types.ts, never the declared MIME), then the row; the file only moves into
 * place inside the transaction. `source` may be a request body stream.
 */
export async function createAttachment(
  actor: Actor,
  ticketId: string,
  file: { bytes?: Uint8Array; stream?: ReadableStream<Uint8Array>; fileName: string },
): Promise<AttachmentRow> {
  const fileName = file.fileName.replace(/[\u0000-\u001f\u007f/\\]/g, "").slice(0, 255).trim() || "datei";
  // Cheap checks before receiving anything.
  await ticketInWorkspace(db, actor, ticketId);
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(attachment).where(and(eq(attachment.ticketId, ticketId), eq(attachment.workspaceId, actor.workspaceId)));
  if (n >= MAX_ATTACHMENTS_PER_TICKET) throw new PartError("max_attachments");
  if ((await freeDiskBytes()) < MIN_FREE_DISK_BYTES) throw new PartError("disk_full");

  const received = await receive(file.stream ?? file.bytes ?? new Uint8Array(), MAX_FILE_BYTES);
  if (received === "too_large") throw new PartError("too_large");
  if (received === "empty") throw new PartError("type_not_allowed");
  const type = classifyFile(fileName, received.head);
  if (!type.ok) {
    await discard(received);
    throw new PartError(type.code);
  }
  const key = randomUUID();
  try {
    return await db.transaction(async (tx) => {
      await ticketInWorkspace(tx, actor, ticketId);
      const [row] = await tx
        .insert(attachment)
        .values({
          workspaceId: actor.workspaceId,
          ticketId,
          key,
          fileName,
          data: null,
          mime: type.mime,
          bytes: received.bytes,
          width: type.image?.width ?? null,
          height: type.image?.height ?? null,
          uploadedBy: actor.userId,
        })
        .returning({ id: attachment.id });
      await log(tx, actor, ticketId, "attachment_added", { fileName });
      await touch(tx, ticketId);
      // Last step before the commit: a failed commit leaves an orphan the sweep removes.
      await place(received, actor.workspaceId, key);
      return (await listAttachments(actor.workspaceId, ticketId, tx)).find((a) => a.id === row!.id)!;
    });
  } catch (e) {
    await discard(received);
    await removeFile(actor.workspaceId, key).catch(() => {});
    if (e instanceof Error && String(e.cause ?? e.message).includes("max_attachments")) throw new PartError("max_attachments");
    throw e;
  }
}

export type AttachmentFile = { mime: string; fileName: string } & ({ data: Buffer; stream?: undefined; size?: undefined } | { data?: undefined; stream: ReadableStream<Uint8Array>; size: number });

/** The bytes of an attachment: old images from Postgres, everything else from the file store. Not from someone else's personal list. */
export async function getAttachmentFile(workspaceId: string, key: string, viewerId: string): Promise<AttachmentFile | null> {
  const [row] = await db
    .select({ data: attachment.data, mime: attachment.mime, fileName: attachment.fileName })
    .from(attachment)
    .innerJoin(ticket, eq(ticket.id, attachment.ticketId))
    .where(and(eq(attachment.workspaceId, workspaceId), eq(attachment.key, key), ticketVisibleTo(workspaceId, viewerId)))
    .limit(1);
  if (!row) return null;
  if (row.data) return { data: row.data, mime: row.mime, fileName: row.fileName };
  const file = await openFile(workspaceId, key);
  return file ? { stream: file.stream, size: file.size, mime: row.mime, fileName: row.fileName } : null;
}

/** Deletes files whose row is gone (deleted tickets/projects/workspaces cascade only in the database). */
export async function sweepAttachmentFiles(): Promise<number> {
  return sweepOrphans(async (workspaceId, keys) => {
    const rows = await db
      .select({ key: attachment.key })
      .from(attachment)
      .where(and(eq(attachment.workspaceId, workspaceId), inArray(attachment.key, keys)));
    return new Set(rows.map((r) => r.key));
  });
}

/** Who may delete a ticket's attachments besides the uploader: the ticket's author and admins. */
export async function canManageAttachments(workspaceId: string, ticketId: string, userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  const [t] = await db
    .select({ createdBy: ticket.createdBy })
    .from(ticket)
    .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, workspaceId)))
    .limit(1);
  return t?.createdBy === userId;
}

/** Allowed for the uploader, the ticket's author and admins (Len, 2026-10-05). */
export async function deleteAttachment(actor: Actor, attachmentId: string, isAdmin: boolean) {
  const key = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ key: attachment.key, ticketId: attachment.ticketId, fileName: attachment.fileName, uploadedBy: attachment.uploadedBy, ticketAuthor: ticket.createdBy })
      .from(attachment)
      .innerJoin(ticket, and(eq(ticket.id, attachment.ticketId), eq(ticket.workspaceId, attachment.workspaceId)))
      .where(and(eq(attachment.id, attachmentId), eq(attachment.workspaceId, actor.workspaceId)))
      .limit(1);
    if (!current) throw new PartError("not_found");
    await ticketInWorkspace(tx, actor, current.ticketId);
    if (!isAdmin && current.uploadedBy !== actor.userId && current.ticketAuthor !== actor.userId) throw new PartError("forbidden");
    await tx.delete(attachment).where(eq(attachment.id, attachmentId));
    await log(tx, actor, current.ticketId, "attachment_removed", { fileName: current.fileName });
    await touch(tx, current.ticketId);
    return current.key;
  });
  // After the commit; a failure here leaves an orphan for the sweep, never a row without file.
  await removeFile(actor.workspaceId, key).catch((e: unknown) => console.error("attachments: remove failed", e instanceof Error ? e.message : e));
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

export type CommentRow = {
  id: string;
  body: string;
  authorId: string;
  authorName: string;
  authorImage: string | null;
  createdAt: string;
  editedAt: string | null;
  /** Top-level comment this one answers (Sprint 11e); null = top level. */
  parentId: string | null;
  /** Emoji reactions with the people who gave them, in the order of the fixed set. */
  reactions: Array<{ emoji: string; userIds: string[] }>;
};

export async function listComments(workspaceId: string, ticketId: string, executor: Tx | typeof db = db): Promise<CommentRow[]> {
  const rows = await executor
    .select({
      id: comment.id,
      body: comment.body,
      authorId: comment.authorId,
      authorName: user.name,
      authorImage: user.image,
      createdAt: comment.createdAt,
      editedAt: comment.editedAt,
      parentId: comment.parentId,
    })
    .from(comment)
    .innerJoin(user, eq(user.id, comment.authorId))
    .where(and(eq(comment.workspaceId, workspaceId), eq(comment.ticketId, ticketId)))
    .orderBy(asc(comment.createdAt));
  const ids = rows.map((r) => r.id);
  const reactions = ids.length
    ? await executor
        .select({ commentId: commentReaction.commentId, emoji: commentReaction.emoji, userId: commentReaction.userId })
        .from(commentReaction)
        .where(and(eq(commentReaction.workspaceId, workspaceId), inArray(commentReaction.commentId, ids)))
        .orderBy(asc(commentReaction.createdAt))
    : [];
  const reactionsOf = (id: string) =>
    REACTIONS.map((emoji) => ({ emoji, userIds: reactions.filter((r) => r.commentId === id && r.emoji === emoji).map((r) => r.userId) })).filter((r) => r.userIds.length > 0);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), editedAt: r.editedAt ? r.editedAt.toISOString() : null, reactions: reactionsOf(r.id) }));
}

/** Active members of the workspace among `ids`, without the actor. */
async function mentionable(tx: Tx, workspaceId: string, ids: string[], actorId: string) {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, ids), ne(membership.userId, actorId)));
  return rows.map((r) => r.id);
}

export async function createComment(actor: Actor, ticketId: string, body: string, replyTo: string | null = null, attachmentIds: string[] = []): Promise<CommentRow> {
  return db.transaction(async (tx) => {
    await ticketInWorkspace(tx, actor, ticketId);
    // A reply hangs on a top-level comment of the same task (a reply to a reply goes to its parent).
    let parent: { id: string; authorId: string } | null = null;
    if (replyTo) {
      const [p] = await tx
        .select({ id: comment.id, parentId: comment.parentId, authorId: comment.authorId })
        .from(comment)
        .where(and(eq(comment.id, replyTo), eq(comment.ticketId, ticketId), eq(comment.workspaceId, actor.workspaceId)))
        .limit(1);
      if (!p) throw new PartError("not_found");
      if (p.parentId) {
        const [top] = await tx.select({ id: comment.id, authorId: comment.authorId }).from(comment).where(eq(comment.id, p.parentId)).limit(1);
        parent = top ?? null;
      } else parent = { id: p.id, authorId: p.authorId };
    }
    const [row] = await tx.insert(comment).values({ workspaceId: actor.workspaceId, ticketId, authorId: actor.userId, body, parentId: parent?.id ?? null }).returning({ id: comment.id });
    // Files uploaded in the comment field (own uploads of this task, not yet part of a comment).
    const linked =
      attachmentIds.length > 0
        ? await tx
            .update(attachment)
            .set({ commentId: row!.id })
            .where(and(inArray(attachment.id, attachmentIds), eq(attachment.ticketId, ticketId), eq(attachment.workspaceId, actor.workspaceId), eq(attachment.uploadedBy, actor.userId), isNull(attachment.commentId)))
            .returning({ id: attachment.id })
        : [];
    // A comment without text is only a carrier for files (feedback 2026-12-03); without one it is refused.
    if (!body.trim() && linked.length === 0) throw new PartError("empty_comment");
    // Mentions → in-app notifications; the author of the answered comment hears of the reply.
    // Nobody else hears of a task in a personal list (ADR 023).
    const personal = await ticketOwner(tx, actor.workspaceId, ticketId);
    const mentioned = personal ? [] : await mentionable(tx, actor.workspaceId, mentionedUserIds(body), actor.userId);
    if (mentioned.length > 0) {
      await tx.insert(notification).values(mentioned.map((userId) => ({ userId, workspaceId: actor.workspaceId, ticketId, actorId: actor.userId, type: "mention", payload: { commentId: row!.id } })));
    }
    if (parent && !personal && !mentioned.includes(parent.authorId)) {
      const [author] = await mentionable(tx, actor.workspaceId, [parent.authorId], actor.userId);
      if (author) await tx.insert(notification).values({ userId: author, workspaceId: actor.workspaceId, ticketId, actorId: actor.userId, type: "reply", payload: { commentId: row!.id } });
    }
    await touch(tx, ticketId);
    return (await listComments(actor.workspaceId, ticketId, tx)).find((c) => c.id === row!.id)!;
  });
}

/** Only the author may edit; author or admins may delete (checked by the caller via `isAdmin`). */
export async function updateComment(actor: Actor, commentId: string, body: string) {
  const [current] = await db.select({ authorId: comment.authorId, ticketId: comment.ticketId }).from(comment).where(and(eq(comment.id, commentId), eq(comment.workspaceId, actor.workspaceId))).limit(1);
  if (!current) throw new PartError("not_found");
  await ticketInWorkspace(db, actor, current.ticketId);
  if (current.authorId !== actor.userId) throw new PartError("forbidden");
  await db.update(comment).set({ body, editedAt: new Date() }).where(eq(comment.id, commentId));
}

export async function deleteComment(actor: Actor, commentId: string, isAdmin: boolean) {
  const [current] = await db.select({ authorId: comment.authorId, ticketId: comment.ticketId }).from(comment).where(and(eq(comment.id, commentId), eq(comment.workspaceId, actor.workspaceId))).limit(1);
  if (!current) throw new PartError("not_found");
  await ticketInWorkspace(db, actor, current.ticketId);
  if (current.authorId !== actor.userId && !isAdmin) throw new PartError("forbidden");
  await db.delete(comment).where(eq(comment.id, commentId));
}

/** Adds or removes one emoji reaction of the actor on a comment (Sprint 11e). */
export async function toggleReaction(actor: Actor, commentId: string, emoji: string): Promise<CommentRow> {
  if (!isReaction(emoji)) throw new PartError("not_found");
  return db.transaction(async (tx) => {
    const [current] = await tx.select({ ticketId: comment.ticketId }).from(comment).where(and(eq(comment.id, commentId), eq(comment.workspaceId, actor.workspaceId))).limit(1);
    if (!current) throw new PartError("not_found");
    await ticketInWorkspace(tx, actor, current.ticketId);
    const mine = and(eq(commentReaction.commentId, commentId), eq(commentReaction.userId, actor.userId), eq(commentReaction.emoji, emoji));
    const removed = await tx.delete(commentReaction).where(mine).returning({ emoji: commentReaction.emoji });
    if (removed.length === 0) await tx.insert(commentReaction).values({ commentId, workspaceId: actor.workspaceId, userId: actor.userId, emoji });
    return (await listComments(actor.workspaceId, current.ticketId, tx)).find((c) => c.id === commentId)!;
  });
}
