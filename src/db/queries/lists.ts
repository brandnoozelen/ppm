import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { project, spaceFolder, taskList, ticket } from "@/db/schema";
import type { Tx } from "@/db/queries/workspaces";
import { keyBetween } from "@/lib/fractional";
import { MAX_FOLDERS_PER_SPACE, MAX_LISTS_PER_SPACE, MAX_LIST_NAME } from "@/lib/limits";
import { hiddenProjectIds } from "@/db/queries/privacy";

// Folders and lists inside a space (ADR 018), named and nested like ClickUp: Space → Ordner →
// Liste → Aufgabe. A list may sit directly in the space; a task may sit directly in the space too
// (ticket.list_id null – everything created before lists existed).
// A personal list (ADR 023) is a space without folders and lists: none can be made, renamed or
// deleted there, and the sidebar never shows its structure.

export type ListErrorCode = "not_found" | "too_many_folders" | "too_many_lists" | "invalid_name" | "invalid_folder";

export class ListError extends Error {
  constructor(public readonly code: ListErrorCode) {
    super(code);
  }
}

export type SpaceFolderRow = { id: string; projectId: string; name: string; sort: string; isTemplate: boolean };
export type TaskListRow = { id: string; projectId: string; folderId: string | null; name: string; sort: string };
export type SpaceStructure = { folders: SpaceFolderRow[]; lists: TaskListRow[] };

type Exec = Tx | typeof db;

export const cleanListName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, MAX_LIST_NAME).trim();

function validName(name: string): string {
  const clean = cleanListName(name);
  if (!clean) throw new ListError("invalid_name");
  return clean;
}

/** Folders and lists of the whole workspace (sidebar, shared spaces only) or of one space. */
export async function listStructure(workspaceId: string, projectId?: string, exec: Exec = db): Promise<SpaceStructure> {
  const [folders, lists] = await Promise.all([
    exec
      .select({ id: spaceFolder.id, projectId: spaceFolder.projectId, name: spaceFolder.name, sort: spaceFolder.sort, isTemplate: spaceFolder.isTemplate })
      .from(spaceFolder)
      .where(and(eq(spaceFolder.workspaceId, workspaceId), projectId ? eq(spaceFolder.projectId, projectId) : sql`${spaceFolder.projectId} not in ${hiddenProjectIds(workspaceId, null)}`))
      .orderBy(asc(spaceFolder.sort)),
    exec
      .select({ id: taskList.id, projectId: taskList.projectId, folderId: taskList.folderId, name: taskList.name, sort: taskList.sort })
      .from(taskList)
      .where(and(eq(taskList.workspaceId, workspaceId), projectId ? eq(taskList.projectId, projectId) : sql`${taskList.projectId} not in ${hiddenProjectIds(workspaceId, null)}`))
      .orderBy(asc(taskList.sort)),
  ]);
  return { folders, lists };
}

/**
 * Columns of the ClickUp list views of a space and its lists (feedback 2026-12-01): list or space id →
 * columns and widths, only for views that show some. The caller has checked access to the space.
 */
export async function viewColumnsOf(workspaceId: string, projectId: string): Promise<Record<string, { columns: string[]; widths: Record<string, number> }>> {
  const [lists, spaces] = await Promise.all([
    db.select({ id: taskList.id, view: taskList.viewColumns }).from(taskList).where(and(eq(taskList.workspaceId, workspaceId), eq(taskList.projectId, projectId))),
    db.select({ id: project.id, view: project.viewColumns }).from(project).where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId))),
  ]);
  const out: Record<string, { columns: string[]; widths: Record<string, number> }> = {};
  for (const r of [...lists, ...spaces]) if (r.view?.columns.length) out[r.id] = { columns: r.view.columns, widths: r.view.widths };
  return out;
}

async function activeSpace(exec: Exec, workspaceId: string, projectId: string) {
  const [p] = await exec
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.workspaceId, workspaceId), isNull(project.archivedAt), isNull(project.ownerUserId)))
    .limit(1);
  if (!p) throw new ListError("not_found");
}

async function folderOf(exec: Exec, workspaceId: string, folderId: string) {
  const [f] = await exec
    .select({ id: spaceFolder.id, projectId: spaceFolder.projectId })
    .from(spaceFolder)
    .where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId), sharedFolder(workspaceId)))
    .limit(1);
  return f ?? null;
}

const sharedFolder = (workspaceId: string) => sql`${spaceFolder.projectId} not in ${hiddenProjectIds(workspaceId, null)}`;
const sharedList = (workspaceId: string) => sql`${taskList.projectId} not in ${hiddenProjectIds(workspaceId, null)}`;

export async function createSpaceFolder(workspaceId: string, projectId: string, name: string, exec: Exec = db): Promise<SpaceFolderRow> {
  const clean = validName(name);
  await activeSpace(exec, workspaceId, projectId);
  const [count] = await exec.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(spaceFolder).where(and(eq(spaceFolder.projectId, projectId), eq(spaceFolder.workspaceId, workspaceId)));
  if ((count?.n ?? 0) >= MAX_FOLDERS_PER_SPACE) throw new ListError("too_many_folders");
  const [last] = await exec.select({ sort: spaceFolder.sort }).from(spaceFolder).where(and(eq(spaceFolder.projectId, projectId), eq(spaceFolder.workspaceId, workspaceId))).orderBy(desc(spaceFolder.sort)).limit(1);
  const [row] = await exec
    .insert(spaceFolder)
    .values({ workspaceId, projectId, name: clean, sort: keyBetween(last?.sort ?? null, null) })
    .returning({ id: spaceFolder.id, projectId: spaceFolder.projectId, name: spaceFolder.name, sort: spaceFolder.sort, isTemplate: spaceFolder.isTemplate });
  return row!;
}

export async function renameSpaceFolder(workspaceId: string, folderId: string, name: string) {
  const clean = validName(name);
  const rows = await db.update(spaceFolder).set({ name: clean }).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId), sharedFolder(workspaceId))).returning({ id: spaceFolder.id });
  if (!rows.length) throw new ListError("not_found");
}

const sortKey = (sort: string) => {
  if (!/^[0-9A-Za-z]{1,200}$/.test(sort)) throw new ListError("invalid_folder");
  return sort;
};

/** New place of a folder among the folders of its space (sidebar drag & drop, Sprint 11c). */
export async function moveSpaceFolder(workspaceId: string, folderId: string, sort: string) {
  const rows = await db.update(spaceFolder).set({ sort: sortKey(sort) }).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId), sharedFolder(workspaceId))).returning({ id: spaceFolder.id });
  if (!rows.length) throw new ListError("not_found");
}

/** New place of a list: into a folder of the same space (or directly into the space) at `sort`. */
export async function moveTaskList(workspaceId: string, listId: string, folderId: string | null, sort: string) {
  const key = sortKey(sort);
  await db.transaction(async (tx) => {
    const [cur] = await tx.select({ projectId: taskList.projectId }).from(taskList).where(and(eq(taskList.id, listId), eq(taskList.workspaceId, workspaceId), sharedList(workspaceId))).limit(1);
    if (!cur) throw new ListError("not_found");
    if (folderId) {
      const [f] = await tx.select({ id: spaceFolder.id }).from(spaceFolder).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId), eq(spaceFolder.projectId, cur.projectId))).limit(1);
      if (!f) throw new ListError("invalid_folder");
    }
    await tx.update(taskList).set({ folderId, sort: key }).where(and(eq(taskList.id, listId), eq(taskList.workspaceId, workspaceId)));
  });
}

/** Its lists stay, directly in the space (FK ON DELETE SET NULL (folder_id), migration 0027). */
export async function deleteSpaceFolder(workspaceId: string, folderId: string) {
  const rows = await db.delete(spaceFolder).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId), sharedFolder(workspaceId))).returning({ id: spaceFolder.id });
  if (!rows.length) throw new ListError("not_found");
}

/** A new list at the end of its folder (or of the space when folderId is null). */
export async function createTaskList(workspaceId: string, input: { projectId: string; folderId: string | null; name: string }, exec: Exec = db): Promise<TaskListRow> {
  const clean = validName(input.name);
  await activeSpace(exec, workspaceId, input.projectId);
  if (input.folderId) {
    const f = await folderOf(exec, workspaceId, input.folderId);
    if (!f || f.projectId !== input.projectId) throw new ListError("invalid_folder");
  }
  const [count] = await exec.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(taskList).where(and(eq(taskList.projectId, input.projectId), eq(taskList.workspaceId, workspaceId)));
  if ((count?.n ?? 0) >= MAX_LISTS_PER_SPACE) throw new ListError("too_many_lists");
  const [last] = await exec
    .select({ sort: taskList.sort })
    .from(taskList)
    .where(and(eq(taskList.projectId, input.projectId), eq(taskList.workspaceId, workspaceId), input.folderId ? eq(taskList.folderId, input.folderId) : isNull(taskList.folderId)))
    .orderBy(desc(taskList.sort))
    .limit(1);
  const [row] = await exec
    .insert(taskList)
    .values({ workspaceId, projectId: input.projectId, folderId: input.folderId, name: clean, sort: keyBetween(last?.sort ?? null, null) })
    .returning({ id: taskList.id, projectId: taskList.projectId, folderId: taskList.folderId, name: taskList.name, sort: taskList.sort });
  return row!;
}

export async function renameTaskList(workspaceId: string, listId: string, name: string) {
  const clean = validName(name);
  const rows = await db.update(taskList).set({ name: clean }).where(and(eq(taskList.id, listId), eq(taskList.workspaceId, workspaceId), sharedList(workspaceId))).returning({ id: taskList.id });
  if (!rows.length) throw new ListError("not_found");
}

/** Its tasks stay, directly in the space (FK ON DELETE SET NULL (list_id), migration 0027). */
export async function deleteTaskList(workspaceId: string, listId: string) {
  const rows = await db.delete(taskList).where(and(eq(taskList.id, listId), eq(taskList.workspaceId, workspaceId), sharedList(workspaceId))).returning({ id: taskList.id });
  if (!rows.length) throw new ListError("not_found");
}

/** True when the list belongs to this space – the check before a task is put into it. */
export async function listInSpace(exec: Exec, workspaceId: string, projectId: string, listId: string): Promise<boolean> {
  const [row] = await exec
    .select({ id: taskList.id })
    .from(taskList)
    .where(and(eq(taskList.id, listId), eq(taskList.projectId, projectId), eq(taskList.workspaceId, workspaceId)))
    .limit(1);
  return Boolean(row);
}

/** Space of a folder or list (server actions check membership of that space's workspace). */
export async function spaceOfList(workspaceId: string, listId: string) {
  const [row] = await db.select({ projectId: taskList.projectId }).from(taskList).where(and(eq(taskList.id, listId), eq(taskList.workspaceId, workspaceId))).limit(1);
  return row?.projectId ?? null;
}

/** Open tasks per list of a space – shown next to the list in the sidebar. */
export async function openCountsByList(workspaceId: string): Promise<Map<string, number>> {
  const rows = await db.execute<{ list_id: string; n: number }>(sql`
    select x."list_id", count(*)::int as n
    from (
      select t."list_id", t."status_id" from ${ticket} t where t."workspace_id" = ${workspaceId} and t."list_id" is not null
      union all
      -- Tasks added to further lists count there too (Sprint 12).
      select l."list_id", t."status_id" from "ticket_list_link" l join ${ticket} t on t."id" = l."ticket_id" where l."workspace_id" = ${workspaceId}
    ) x join "status" s on s."id" = x."status_id"
    where s."category" <> 'done'
    group by x."list_id"`);
  return new Map(rows.map((r) => [r.list_id, Number(r.n)]));
}
