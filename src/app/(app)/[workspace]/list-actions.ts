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

export async function createSpaceFolderAction(input: { workspaceId: string; projectId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const folder = await createSpaceFolder(ws, id.parse(input.projectId), name.parse(input.name));
    await expand(ws, userId, [folder.projectId, folder.id]);
    return folder.id;
  });
}

export async function renameSpaceFolderAction(input: { workspaceId: string; folderId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, (ws) => renameSpaceFolder(ws, id.parse(input.folderId), name.parse(input.name)));
}

export async function deleteSpaceFolderAction(input: { workspaceId: string; folderId: string }): Promise<ListResult> {
  return run(input.workspaceId, (ws) => deleteSpaceFolder(ws, id.parse(input.folderId)), { admin: true });
}

export async function createTaskListAction(input: { workspaceId: string; projectId: string; folderId: string | null; name: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const list = await createTaskList(ws, { projectId: id.parse(input.projectId), folderId: input.folderId === null ? null : id.parse(input.folderId), name: name.parse(input.name) });
    await expand(ws, userId, [list.projectId, list.folderId]);
    return list.id;
  });
}

export async function renameTaskListAction(input: { workspaceId: string; listId: string; name: string }): Promise<ListResult> {
  return run(input.workspaceId, (ws) => renameTaskList(ws, id.parse(input.listId), name.parse(input.name)));
}

export async function deleteTaskListAction(input: { workspaceId: string; listId: string }): Promise<ListResult> {
  return run(input.workspaceId, (ws) => deleteTaskList(ws, id.parse(input.listId)), { admin: true });
}
