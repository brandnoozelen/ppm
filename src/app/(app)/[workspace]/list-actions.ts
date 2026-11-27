"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createSpaceFolder,
  createTaskList,
  deleteSpaceFolder,
  deleteTaskList,
  ListError,
  moveSpaceFolder,
  moveTaskList,
  renameSpaceFolder,
  renameTaskList,
} from "@/db/queries/lists";
import { getPrefs, updatePrefs } from "@/db/queries/explorer";
import { logChange } from "@/db/queries/change-log";
import { db } from "@/db/client";
import { spaceFolder, taskList } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { hasRole, requireMember } from "@/lib/authz";
import { createFolderFromTemplate, setFolderTemplate, templateContent, TemplateError, type TemplateContent } from "@/db/queries/templates";
import { dueDateSchema } from "@/lib/validation/ticket";
import { MAX_TEMPLATE_TASKS } from "@/lib/limits";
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
    if (e instanceof TemplateError) return { ok: false, error: t.timing.errors[e.code] };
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

// Sidebar drag & drop (Sprint 11c): every member may reorder, like renaming.
const sort = z.string().min(1).max(200).regex(/^[0-9A-Za-z]+$/);

export async function moveSpaceFolderAction(input: { workspaceId: string; folderId: string; sort: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws) => {
    await moveSpaceFolder(ws, id.parse(input.folderId), sort.parse(input.sort));
  });
}

export async function moveTaskListAction(input: { workspaceId: string; listId: string; folderId: string | null; sort: string }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const listId = id.parse(input.listId);
    const before = await nodeOf(ws, "list", listId);
    await moveTaskList(ws, listId, input.folderId === null ? null : id.parse(input.folderId), sort.parse(input.sort));
    const after = await nodeOf(ws, "list", listId);
    // Into another folder is worth a line in the change log; a new place among siblings is not.
    if (before && after && before.folder !== after.folder) await log(ws, userId, "list", after, "moved", { from: before.folder ?? null, to: after.folder ?? null });
  });
}

// Folder templates (ADR 022): every member may mark folders and create folders from templates (like
// creating folders); the dialog computes the dates, the server only checks them.

export async function setFolderTemplateAction(input: { workspaceId: string; folderId: string; isTemplate: boolean }): Promise<ListResult> {
  return run(input.workspaceId, async (ws, userId) => {
    const folderId = id.parse(input.folderId);
    await setFolderTemplate(ws, folderId, z.boolean().parse(input.isTemplate));
    const node = await nodeOf(ws, "folder", folderId);
    if (node) await log(ws, userId, "folder", node, input.isTemplate ? "template" : "untemplate");
  });
}

export type TemplateResult = { ok: true; data: TemplateContent } | { ok: false; error: string };

export async function templateContentAction(input: { workspaceId: string; folderId: string }): Promise<TemplateResult> {
  let data: TemplateContent | null = null;
  const r = await run(input.workspaceId, async (ws) => {
    data = await templateContent(ws, id.parse(input.folderId));
  });
  return r.ok && data ? { ok: true, data } : { ok: false, error: r.ok ? "" : r.error };
}

const fromTemplateSchema = z.object({
  templateId: id,
  projectId: id,
  name,
  tasks: z.record(id, dueDateSchema).refine((m) => Object.keys(m).length <= MAX_TEMPLATE_TASKS),
});

export async function createFromTemplateAction(input: { workspaceId: string; templateId: string; projectId: string; name: string; tasks: Record<string, string | null> }): Promise<ListResult & { created?: number }> {
  let created = 0;
  const r = await run(input.workspaceId, async (ws, userId) => {
    const data = fromTemplateSchema.parse(input);
    const result = await createFolderFromTemplate({ userId, workspaceId: ws }, data);
    created = result.created;
    const node = await nodeOf(ws, "folder", result.folderId);
    const [tpl] = await db.select({ name: spaceFolder.name }).from(spaceFolder).where(and(eq(spaceFolder.id, data.templateId), eq(spaceFolder.workspaceId, ws))).limit(1);
    if (node) await log(ws, userId, "folder", node, "created", { template: tpl?.name ?? null });
    await expand(ws, userId, [data.projectId, result.folderId]);
    return result.folderId;
  });
  return r.ok ? { ...r, created } : r;
}
