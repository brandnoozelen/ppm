"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createSpaceFolder,
  createTaskList,
  deleteSpaceFolder,
  deleteTaskList,
  ListError,
  renameSpaceFolder,
  renameTaskList,
} from "@/db/queries/lists";
import { getPrefs, updatePrefs } from "@/db/queries/explorer";
import { logChange } from "@/db/queries/change-log";
import { db } from "@/db/client";
import { spaceFolder, taskList } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { MAX_LIST_NAME } from "@/lib/limits";

// Folders and lists inside a space (ADR 018). Every member may create and rename them (like
// spaces); deleting is for admins (like groups). Called from the sidebar with optimistic UI, so
// the actions return a result instead of throwing.

export type ListResult = { ok: true; id?: string } | { ok: false; error: string };

const id = z.uuid();
const name = z.string().max(MAX_LIST_NAME * 2);

/** Opens the new item's place in the sidebar (stored before the layout refreshes, like new groups). */
async function expand(workspaceId: string, userId: string, ids: Array<string | null>) {
  const prefs = await getPrefs(workspaceId, userId);
  const missing = ids.filter((id): id is string => Boolean(id) && !prefs.expandedFolders.includes(id!));
  if (missing.length) await updatePrefs(workspaceId, userId, { expandedFolders: [...prefs.expandedFolders, ...missing].slice(-500) });
}

async function run(workspaceId: unknown, fn: (wsId: string, userId: string) => Promise<string | void>, options: { admin?: boolean } = {}): Promise<ListResult> {
  const t = await getT();
  const ws = id.safeParse(workspaceId);
  if (!ws.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: ws.data });
  if (options.admin && !hasRole(ctx, "admin")) return { ok: false, error: t.members.noPermission };
  try {
    const created = await fn(ctx.workspace.id, ctx.user.id);
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return created ? { ok: true, id: created } : { ok: true };
  } catch (e) {
    if (e instanceof ListError) return { ok: false, error: t.listForms.errors[e.code] };
    if (e instanceof z.ZodError) return { ok: false, error: t.common.invalidInput };
    throw e;
  }
}

type Node = { name: string; projectId: string; folder?: string | null };

/** A folder or list as it is now (before a rename or delete), with its folder's name for lists. */
async function nodeOf(ws: string, kind: "folder" | "list", id: string): Promise<Node | null> {
  if (kind === "folder") {
    const [f] = await db.select({ name: spaceFolder.name, projectId: spaceFolder.projectId }).from(spaceFolder).where(and(eq(spaceFolder.id, id), eq(spaceFolder.workspaceId, ws))).limit(1);
    return f ?? null;
  }
  const [l] = await db
    .select({ name: taskList.name, projectId: taskList.projectId, folder: spaceFolder.name })
    .from(taskList)
    .leftJoin(spaceFolder, eq(spaceFolder.id, taskList.folderId))
    .where(and(eq(taskList.id, id), eq(taskList.workspaceId, ws)))
    .limit(1);
  return l ?? null;
}

const log = (ws: string, actorId: string, entity: "folder" | "list", node: Node, type: string, payload: Record<string, unknown> = {}) =>
  logChange({ workspaceId: ws, actorId, entity, projectId: node.projectId, subject: node.folder ? `${node.folder} / ${node.name}` : node.name, type, payload });

export async function createSpaceFolderAction(input: { workspaceId: string; projectId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const folder = await createSpaceFolder(ws, id.parse(input.projectId), name.parse(input.name));
    await log(ws, userId, "folder", folder, "created");
    await expand(ws, userId, [folder.projectId, folder.id]);
    return folder.id;
  });
}

export async function renameSpaceFolderAction(input: { workspaceId: string; folderId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const folderId = id.parse(input.folderId);
    const before = await nodeOf(ws, "folder", folderId);
    await renameSpaceFolder(ws, folderId, name.parse(input.name));
    const after = await nodeOf(ws, "folder", folderId);
    if (before && after && before.name !== after.name) await log(ws, userId, "folder", after, "renamed", { from: before.name, to: after.name });
  });
}

export async function deleteSpaceFolderAction(input: { workspaceId: string; folderId: string }): Promise<ListResult> {
  return run(
    input.workspaceId,
    async (ws, userId) => {
      const folderId = id.parse(input.folderId);
      const before = await nodeOf(ws, "folder", folderId);
      await deleteSpaceFolder(ws, folderId);
      if (before) await log(ws, userId, "folder", before, "deleted");
    },
    { admin: true },
  );
}

export async function createTaskListAction(input: { workspaceId: string; projectId: string; folderId: string | null; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const list = await createTaskList(ws, { projectId: id.parse(input.projectId), folderId: input.folderId === null ? null : id.parse(input.folderId), name: name.parse(input.name) });
    const node = await nodeOf(ws, "list", list.id);
    if (node) await log(ws, userId, "list", node, "created");
    await expand(ws, userId, [list.projectId, list.folderId]);
    return list.id;
  });
}

export async function renameTaskListAction(input: { workspaceId: string; listId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const listId = id.parse(input.listId);
    const before = await nodeOf(ws, "list", listId);
    await renameTaskList(ws, listId, name.parse(input.name));
    const after = await nodeOf(ws, "list", listId);
    if (before && after && before.name !== after.name) await log(ws, userId, "list", after, "renamed", { from: before.name, to: after.name });
  });
}

export async function deleteTaskListAction(input: { workspaceId: string; listId: string }): Promise<ListResult> {
  return run(
    input.workspaceId,
    async (ws, userId) => {
      const listId = id.parse(input.listId);
      const before = await nodeOf(ws, "list", listId);
      await deleteTaskList(ws, listId);
      if (before) await log(ws, userId, "list", before, "deleted");
    },
    { admin: true },
  );
}
