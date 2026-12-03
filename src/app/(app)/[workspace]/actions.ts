"use server";

import { LIST_COLUMNS } from "@/components/tickets/list-columns";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PANEL_MAX, PANEL_MIN, SIDE_MAX, SIDE_MIN, TICKET_VIEWS } from "@/lib/ticket-view";
import { SIDEBAR_MAX, SIDEBAR_MIN } from "@/lib/sidebar-width";
import { cleanListLayout, COLUMN_MAX, COLUMN_MIN, MAX_LAYOUT_COLUMNS, MAX_LAYOUT_SPACES } from "@/lib/list-layout";
import { db } from "@/db/client";
import { getPrefs, lastFolderSort, lastProjectSort, updatePrefs } from "@/db/queries/explorer";
import { createFolder, deleteFolder, folderExists, folderName as getExplorerFolderName, moveFolder, renameFolder } from "@/db/queries/folders";
import { diff, logChange, spaceSnapshot } from "@/db/queries/change-log";
import { createSavedView, deleteSavedView, type SavedViewRow } from "@/db/queries/views";
import { clearNotifications, markRead, markUnread, restoreNotifications, snooze } from "@/db/queries/notifications";
import {
  createProjectWithDefaults,
  createStatus,
  deleteStatus,
  findProjectByKey,
  listStatuses,
  projectKeyTaken,
  updateProject,
  updateStatus,
} from "@/db/queries/projects";
import { canSeeProject, projectOwner } from "@/db/queries/privacy";
import { hasRole, requireMember, requireRole } from "@/lib/authz";
import { workspace as workspaceTable } from "@/db/schema";
import { eq } from "drizzle-orm";
import { keyBetween } from "@/lib/fractional";
import { getLocale, getT } from "@/lib/i18n/server";
import { createProjectSchema, folderNameSchema, statusSchema, updateProjectSchema } from "@/lib/validation/project";

export type FormState = { error?: string; fieldErrors?: Record<string, string>; ok?: boolean };
export type Result = { ok: true } | { ok: false; error: string };

const id = z.uuid();
const sortKey = z.string().min(1).max(200).regex(/^[0-9A-Za-z]+$/);

function refresh(slug: string) {
  revalidatePath(`/${slug}`, "layout");
}

async function fieldErrors(error: z.ZodError): Promise<Record<string, string>> {
  const t = await getT();
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= t.validation(issue.message);
  return out;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export async function createProjectAction(_: FormState, formData: FormData): Promise<FormState> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: id.parse(formData.get("workspaceId")) });
  const parsed = createProjectSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: await fieldErrors(parsed.error) };
  const input = parsed.data;
  const wsId = ctx.workspace.id;

  if (input.folderId && !(await folderExists(wsId, input.folderId))) return { error: t.explorer.folderGone };
  if (await projectKeyTaken(wsId, input.key)) return { fieldErrors: { key: t.explorer.keyTaken(input.key) } };

  const sort = keyBetween(await lastProjectSort(wsId, input.folderId), null);
  await db.transaction(async (tx) => {
    const { project: created } = await createProjectWithDefaults(tx, {
      workspaceId: wsId,
      name: input.name,
      key: input.key,
      color: input.color,
      icon: input.icon ?? undefined,
      folderId: input.folderId,
      sort,
    }, await getLocale());
    await logChange({ workspaceId: wsId, actorId: ctx.user.id, entity: "space", projectId: created.id, subject: input.name, type: "created", payload: { key: input.key } }, tx);
  });
  refresh(ctx.workspace.slug);
  redirect(`/${ctx.workspace.slug}/p/${input.key}`);
}

export async function updateProjectAction(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireMember({ workspaceId: id.parse(formData.get("workspaceId")) });
  const projectId = id.parse(formData.get("projectId"));
  const parsed = updateProjectSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: await fieldErrors(parsed.error) };
  // Someone else's personal list does not exist for this person (ADR 023).
  if (!(await canSeeProject(db, ctx.workspace.id, ctx.user.id, projectId))) return { error: (await getT()).common.invalidInput };
  const before = await spaceSnapshot(ctx.workspace.id, projectId);
  await updateProject(ctx.workspace.id, projectId, parsed.data);
  const changed = before ? diff(before, { ...parsed.data, icon: parsed.data.icon || null }, ["name", "color", "icon"]) : {};
  if (before && Object.keys(changed).length) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "space", projectId, subject: parsed.data.name, type: "updated", payload: { changes: changed } });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function setProjectArchivedAction(formData: FormData) {
  const ctx = await requireRole({ workspaceId: id.parse(formData.get("workspaceId")) }, "admin");
  const projectId = id.parse(formData.get("projectId"));
  const archived = formData.get("archived") === "true";
  // Personal lists are neither archived nor restored (ADR 023).
  if ((await projectOwner(db, ctx.workspace.id, projectId)) !== null) return;
  const before = await spaceSnapshot(ctx.workspace.id, projectId);
  await updateProject(ctx.workspace.id, projectId, { archivedAt: archived ? new Date() : null });
  if (before) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "space", projectId, subject: before.name, type: archived ? "archived" : "restored" });
  refresh(ctx.workspace.slug);
  // Only the settings page form asks for a redirect; the sidebar shows an undo toast instead.
  if (archived && formData.get("redirect") === "true") redirect(`/${ctx.workspace.slug}`);
}

const moveProjectInput = z.object({ workspaceId: id, projectId: id, folderId: id.nullable(), sort: sortKey });

/** Drag & drop / "move to" – called with optimistic UI, so it returns instead of throwing. */
export async function moveProjectAction(input: z.input<typeof moveProjectInput>): Promise<Result> {
  const t = await getT();
  const data = moveProjectInput.safeParse(input);
  if (!data.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: data.data.workspaceId });
  if (data.data.folderId && !(await folderExists(ctx.workspace.id, data.data.folderId))) return { ok: false, error: t.explorer.folderGone };
  // Only shared spaces sit in the sidebar groups (ADR 023).
  if ((await projectOwner(db, ctx.workspace.id, data.data.projectId)) !== null) return { ok: false, error: t.common.invalidInput };
  const before = await spaceSnapshot(ctx.workspace.id, data.data.projectId);
  await updateProject(ctx.workspace.id, data.data.projectId, { folderId: data.data.folderId, sort: data.data.sort });
  const after = await spaceSnapshot(ctx.workspace.id, data.data.projectId);
  // Reordering alone is no change worth logging; another group is.
  if (before && after && before.folder !== after.folder) {
    await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "space", projectId: data.data.projectId, subject: before.name, type: "moved", payload: { from: before.folder, to: after.folder } });
  }
  refresh(ctx.workspace.slug);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

export async function createFolderAction(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireMember({ workspaceId: id.parse(formData.get("workspaceId")) });
  const name = folderNameSchema.safeParse(formData.get("name"));
  if (!name.success) return { fieldErrors: { name: (await getT()).validation(name.error.issues[0]!.message) } };
  const sort = keyBetween(await lastFolderSort(ctx.workspace.id), null);
  const folder = await createFolder(ctx.workspace.id, name.data, sort);
  await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "group", subject: name.data, type: "created" });
  const prefs = await getPrefs(ctx.workspace.id, ctx.user.id);
  await updatePrefs(ctx.workspace.id, ctx.user.id, { expandedFolders: [...prefs.expandedFolders, folder.id] });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function renameFolderAction(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await requireMember({ workspaceId: id.parse(formData.get("workspaceId")) });
  const name = folderNameSchema.safeParse(formData.get("name"));
  if (!name.success) return { fieldErrors: { name: (await getT()).validation(name.error.issues[0]!.message) } };
  const folderId = id.parse(formData.get("folderId"));
  const old = (await getExplorerFolderName(ctx.workspace.id, folderId)) ?? "";
  await renameFolder(ctx.workspace.id, folderId, name.data);
  if (old !== name.data) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "group", subject: name.data, type: "renamed", payload: { from: old, to: name.data } });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function deleteFolderAction(input: { workspaceId: string; folderId: string }): Promise<Result> {
  const t = await getT();
  const ctx = await requireMember({ workspaceId: id.parse(input.workspaceId) });
  if (!hasRole(ctx, "admin")) return { ok: false, error: t.members.noPermission };
  const folderId = id.parse(input.folderId);
  const old = await getExplorerFolderName(ctx.workspace.id, folderId);
  await deleteFolder(ctx.workspace.id, folderId);
  if (old !== null) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "group", subject: old, type: "deleted" });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function moveFolderAction(input: { workspaceId: string; folderId: string; sort: string }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, folderId: id, sort: sortKey }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await moveFolder(ctx.workspace.id, parsed.data.folderId, parsed.data.sort);
  refresh(ctx.workspace.slug);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Per-user preferences (no revalidation – the client already shows the new state)
// ---------------------------------------------------------------------------

const prefsInput = z.object({
  workspaceId: id,
  sidebarCollapsed: z.boolean().optional(),
  expandedFolders: z.array(id).max(500).optional(),
  favorites: z.array(id).max(500).optional(),
  confetti: z.boolean().optional(),
  hiddenColumns: z.array(z.enum(LIST_COLUMNS)).max(LIST_COLUMNS.length).optional(),
  ticketView: z.enum(TICKET_VIEWS).optional(),
  ticketPanelWidth: z.number().int().min(PANEL_MIN).max(PANEL_MAX).optional(),
  ticketSideWidth: z.number().int().min(SIDE_MIN).max(SIDE_MAX).optional(),
  sidebarWidth: z.number().int().min(SIDEBAR_MIN).max(SIDEBAR_MAX).optional(),
  listLayout: z
    .object({
      order: z.array(z.string().max(64)).max(MAX_LAYOUT_COLUMNS),
      widths: z.record(z.string().max(64), z.number().int().min(COLUMN_MIN).max(COLUMN_MAX)).refine((w) => Object.keys(w).length <= MAX_LAYOUT_COLUMNS),
      fields: z.record(z.string().max(64), z.array(z.string().max(64)).max(MAX_LAYOUT_COLUMNS)).refine((f) => Object.keys(f).length <= MAX_LAYOUT_SPACES),
      // Own columns per list or space and the switched-on calculations (feedback 2026-12-01).
      views: z.record(z.string().max(64), z.array(z.string().max(64)).max(MAX_LAYOUT_COLUMNS)).refine((v) => Object.keys(v).length <= MAX_LAYOUT_SPACES).optional(),
      calcs: z.array(z.string().max(64)).max(MAX_LAYOUT_COLUMNS).optional(),
    })
    .transform(cleanListLayout)
    .optional(),
});

export async function savePrefsAction(input: z.input<typeof prefsInput>): Promise<Result> {
  const t = await getT();
  const parsed = prefsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const { workspaceId, ...patch } = parsed.data;
  const ctx = await requireMember({ workspaceId });
  await updatePrefs(ctx.workspace.id, ctx.user.id, patch);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Statuses (project settings)
// ---------------------------------------------------------------------------

async function projectContext(formData: FormData) {
  const ctx = await requireMember({ workspaceId: id.parse(formData.get("workspaceId")) });
  const project = await findProjectByKey(ctx.workspace.id, String(formData.get("projectKey") ?? ""), ctx.user.id);
  if (!project) throw new Error("project_not_found");
  return { ctx, project };
}

export async function createStatusAction(_: FormState, formData: FormData): Promise<FormState> {
  const { ctx, project } = await projectContext(formData);
  const parsed = statusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: await fieldErrors(parsed.error) };
  const statuses = await listStatuses(ctx.workspace.id, project.id);
  // New statuses go before the first "done" status, so "Erledigt" stays last.
  const firstDone = statuses.findIndex((s) => s.category === "done");
  const before = firstDone > 0 ? statuses[firstDone - 1]!.sort : firstDone === 0 ? null : (statuses.at(-1)?.sort ?? null);
  const after = firstDone >= 0 ? statuses[firstDone]!.sort : null;
  await createStatus(ctx.workspace.id, project.id, { ...parsed.data, sort: keyBetween(before, after) });
  await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "status", projectId: project.id, subject: parsed.data.name, type: "created", payload: { category: parsed.data.category } });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function updateStatusAction(_: FormState, formData: FormData): Promise<FormState> {
  const t = await getT();
  const { ctx, project } = await projectContext(formData);
  const statusId = id.parse(formData.get("statusId"));
  const parsed = statusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: await fieldErrors(parsed.error) };
  const statuses = await listStatuses(ctx.workspace.id, project.id);
  if (!statuses.some((s) => s.id === statusId)) return { error: t.common.invalidInput };
  const target = statuses.find((s) => s.id === statusId)!;
  if (target.category === "done" && parsed.data.category !== "done" && statuses.filter((s) => s.category === "done").length === 1) {
    return { error: t.projectSettings.needsDone };
  }
  await updateStatus(ctx.workspace.id, project.id, statusId, parsed.data);
  const changed = diff(target, parsed.data, ["name", "color", "category", "wipLimit"]);
  if (Object.keys(changed).length) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "status", projectId: project.id, subject: parsed.data.name, type: "updated", payload: { changes: changed } });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

export async function moveStatusAction(formData: FormData) {
  const { ctx, project } = await projectContext(formData);
  const statusId = id.parse(formData.get("statusId"));
  const direction = z.enum(["up", "down"]).parse(formData.get("direction"));
  const statuses = await listStatuses(ctx.workspace.id, project.id);
  const i = statuses.findIndex((s) => s.id === statusId);
  if (i < 0) return;
  const others = statuses.filter((s) => s.id !== statusId).map((s) => s.sort);
  const target = direction === "up" ? i - 1 : i + 1;
  if (target < 0 || target > others.length) return;
  const sort = keyBetween(others[target - 1] ?? null, others[target] ?? null);
  await updateStatus(ctx.workspace.id, project.id, statusId, { sort });
  refresh(ctx.workspace.slug);
}

export async function deleteStatusAction(_: FormState, formData: FormData): Promise<FormState> {
  const t = await getT();
  const { ctx, project } = await projectContext(formData);
  const statusId = id.parse(formData.get("statusId"));
  const targetRaw = String(formData.get("targetStatusId") ?? "");
  const statuses = await listStatuses(ctx.workspace.id, project.id);
  const target = statuses.find((s) => s.id === statusId);
  if (!target) return { error: t.common.invalidInput };
  if (statuses.length <= 1) return { error: t.projectSettings.needsOne };
  if (target.category === "done" && statuses.filter((s) => s.category === "done").length === 1) return { error: t.projectSettings.needsDone };
  const moveTo = targetRaw && statuses.some((s) => s.id === targetRaw && s.id !== statusId) ? targetRaw : null;
  if (target.ticketCount > 0 && !moveTo) return { error: t.projectSettings.chooseTarget };
  await deleteStatus(ctx.workspace.id, project.id, statusId, moveTo);
  await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "status", projectId: project.id, subject: target.name, type: "deleted", payload: { movedTo: statuses.find((s) => s.id === moveTo)?.name ?? null, tasks: target.ticketCount } });
  refresh(ctx.workspace.slug);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Saved views (per user)
// ---------------------------------------------------------------------------

export async function createSavedViewAction(input: { workspaceId: string; projectId: string; name: string; query: string }): Promise<{ ok: true; view: SavedViewRow } | { ok: false; error: string }> {
  const t = await getT();
  const parsed = z
    .object({ workspaceId: id, projectId: id, name: z.string().trim().min(1, t.views.nameRequired).max(60, t.views.nameTooLong), query: z.string().max(2000) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: t.validation(parsed.error.issues[0]?.message ?? t.common.invalidInput) };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  if (!(await canSeeProject(db, ctx.workspace.id, ctx.user.id, parsed.data.projectId))) return { ok: false, error: t.common.invalidInput };
  const view = await createSavedView(ctx.workspace.id, ctx.user.id, parsed.data.projectId, parsed.data.name, parsed.data.query);
  return view ? { ok: true, view } : { ok: false, error: t.common.invalidInput };
}

export async function deleteSavedViewAction(input: { workspaceId: string; viewId: string }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, viewId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await deleteSavedView(ctx.workspace.id, ctx.user.id, parsed.data.viewId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Dashboard settings
// ---------------------------------------------------------------------------

export async function setWorkloadThresholdAction(formData: FormData) {
  const ctx = await requireRole({ workspaceId: id.parse(formData.get("workspaceId")) }, "admin");
  const threshold = z.coerce.number().int().min(1).max(999).safeParse(formData.get("threshold"));
  if (threshold.success) {
    await db.update(workspaceTable).set({ workloadThreshold: threshold.data }).where(eq(workspaceTable.id, ctx.workspace.id));
  }
  const back = String(formData.get("redirectTo") ?? "");
  refresh(ctx.workspace.slug);
  redirect(back.startsWith(`/${ctx.workspace.slug}/`) ? back : `/${ctx.workspace.slug}/dashboard`);
}

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

export async function markNotificationsReadAction(input: { workspaceId: string; ids?: string[] }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, ids: z.array(id).max(500).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await markRead(ctx.workspace.id, ctx.user.id, parsed.data.ids);
  refresh(ctx.workspace.slug);
  return { ok: true };
}

/** "Als ungelesen markieren" in the inbox (Sprint 11e). */
export async function markNotificationsUnreadAction(input: { workspaceId: string; ids: string[] }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, ids: z.array(id).min(1).max(500) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await markUnread(ctx.workspace.id, ctx.user.id, parsed.data.ids);
  refresh(ctx.workspace.slug);
  return { ok: true };
}

/** "Löschen" in the inbox (into the tab "Gelöscht") or back again. */
export async function clearNotificationsAction(input: { workspaceId: string; ids: string[]; restore?: boolean }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, ids: z.array(id).min(1).max(500), restore: z.boolean().optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  if (parsed.data.restore) await restoreNotifications(ctx.workspace.id, ctx.user.id, parsed.data.ids);
  else await clearNotifications(ctx.workspace.id, ctx.user.id, parsed.data.ids);
  refresh(ctx.workspace.slug);
  return { ok: true };
}

/** "Später erinnern" (Sprint 11e): back as unread at `until` (in the future, at most 60 days ahead). */
export async function snoozeNotificationsAction(input: { workspaceId: string; ids: string[]; until: string }): Promise<Result> {
  const t = await getT();
  const parsed = z.object({ workspaceId: id, ids: z.array(id).min(1).max(500), until: z.iso.datetime({ offset: true }) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: t.common.invalidInput };
  const until = new Date(parsed.data.until);
  const now = Date.now();
  if (until.getTime() <= now || until.getTime() > now + 60 * 24 * 3600 * 1000) return { ok: false, error: t.common.invalidInput };
  const ctx = await requireMember({ workspaceId: parsed.data.workspaceId });
  await snooze(ctx.workspace.id, ctx.user.id, parsed.data.ids, until);
  refresh(ctx.workspace.slug);
  return { ok: true };
}
