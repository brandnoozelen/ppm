import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { activity, customField, customFieldSpace, membership, project, spaceFolder, status, subtask, taskList, ticket, ticketAssignee, ticketFieldValue, ticketLabel } from "@/db/schema";
import { createSpaceFolder, createTaskList, ListError } from "@/db/queries/lists";
import { nextTicketNumber } from "@/db/queries/projects";
import type { Actor } from "@/db/queries/tickets";
import { MAX_TEMPLATE_TASKS } from "@/lib/limits";
import type { TicketType } from "@/lib/ticket-hierarchy";
import { dueDateToTimestamp, timestampToDueDate } from "@/lib/validation/ticket";

// Folder templates (ADR 022): any folder of a space can be marked as a template. "Ordner aus Vorlage"
// copies its lists and tasks into a new folder; the dialog computes the due dates from the key dates
// (src/lib/timing.ts) and people can change every date before anything is created – what ClickUp's
// templates cannot do.

export type TemplateErrorCode = "not_found" | "not_template" | "too_many_tickets" | "project_archived";

export class TemplateError extends Error {
  constructor(public readonly code: TemplateErrorCode) {
    super(code);
  }
}

export type TemplateTask = {
  id: string;
  listId: string;
  parentId: string | null;
  type: TicketType;
  title: string;
  timingAnchorId: string | null;
  timingRule: string | null;
  dueDate: string | null;
};

export type TemplateContent = { id: string; name: string; projectId: string; lists: Array<{ id: string; name: string }>; tasks: TemplateTask[] };

export async function setFolderTemplate(workspaceId: string, folderId: string, isTemplate: boolean) {
  const rows = await db.update(spaceFolder).set({ isTemplate }).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId))).returning({ id: spaceFolder.id });
  if (!rows.length) throw new ListError("not_found");
}

/** Lists and tasks of a template folder, in sidebar and list order (parents before their subtasks). */
export async function templateContent(workspaceId: string, folderId: string, exec: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0] = db): Promise<TemplateContent> {
  const [folder] = await exec
    .select({ id: spaceFolder.id, name: spaceFolder.name, projectId: spaceFolder.projectId, isTemplate: spaceFolder.isTemplate })
    .from(spaceFolder)
    .where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, workspaceId)))
    .limit(1);
  if (!folder) throw new TemplateError("not_found");
  if (!folder.isTemplate) throw new TemplateError("not_template");
  const lists = await exec
    .select({ id: taskList.id, name: taskList.name })
    .from(taskList)
    .where(and(eq(taskList.folderId, folderId), eq(taskList.workspaceId, workspaceId)))
    .orderBy(asc(taskList.sort));
  const rows = lists.length
    ? await exec
        .select({ id: ticket.id, listId: ticket.listId, parentId: ticket.parentId, type: ticket.type, title: ticket.title, timingAnchorId: ticket.timingAnchorId, timingRule: ticket.timingRule, dueAt: ticket.dueAt })
        .from(ticket)
        .where(and(eq(ticket.workspaceId, workspaceId), inArray(ticket.listId, lists.map((l) => l.id))))
        .orderBy(asc(ticket.sort))
    : [];
  if (rows.length > MAX_TEMPLATE_TASKS) throw new TemplateError("too_many_tickets");
  const tasks = rows.map((r) => ({ id: r.id, listId: r.listId!, parentId: r.parentId, type: r.type, title: r.title, timingAnchorId: r.timingAnchorId, timingRule: r.timingRule, dueDate: timestampToDueDate(r.dueAt) }));
  // List order, each parent directly before its children (the copy needs parents first).
  const listRank = new Map(lists.map((l, i) => [l.id, i]));
  const ordered = [...tasks].sort((a, b) => (listRank.get(a.listId) ?? 0) - (listRank.get(b.listId) ?? 0));
  const known = new Set(tasks.map((t) => t.id));
  const out: TemplateTask[] = [];
  const add = (t: TemplateTask) => {
    out.push(t);
    for (const c of ordered) if (c.parentId === t.id) add(c);
  };
  for (const t of ordered) if (!t.parentId || !known.has(t.parentId)) add(t);
  tasks.splice(0, tasks.length, ...out);
  return { id: folder.id, name: folder.name, projectId: folder.projectId, lists, tasks };
}

export type FromTemplateInput = {
  templateId: string;
  projectId: string;
  name: string;
  /** Tasks to create (template task id → due date or null). Missing ids are left out. */
  tasks: Record<string, string | null>;
};

/**
 * Creates the folder with its lists and the chosen tasks in one transaction. Copied: title,
 * description, type and hierarchy, priority, people, tags, custom fields, checklist (not done),
 * timing. Status: the space's first open status. Not copied: comments, files, start dates. A subtask
 * whose parent is left out is left out too. No notifications – like an import, a template is not a
 * person assigning work.
 */
export async function createFolderFromTemplate(actor: Actor, input: FromTemplateInput): Promise<{ folderId: string; created: number }> {
  return db.transaction(async (tx) => {
    const ws = actor.workspaceId;
    const tpl = await templateContent(ws, input.templateId, tx);
    const [target] = await tx.select({ id: project.id, archivedAt: project.archivedAt }).from(project).where(and(eq(project.id, input.projectId), eq(project.workspaceId, ws))).limit(1);
    if (!target) throw new TemplateError("not_found");
    if (target.archivedAt) throw new TemplateError("project_archived");

    const folder = await createSpaceFolder(ws, target.id, input.name, tx);
    const listMap = new Map<string, string>();
    for (const l of tpl.lists) listMap.set(l.id, (await createTaskList(ws, { projectId: target.id, folderId: folder.id, name: l.name }, tx)).id);

    const [open] = await tx
      .select({ id: status.id })
      .from(status)
      .where(and(eq(status.projectId, target.id), eq(status.workspaceId, ws)))
      .orderBy(sql`case when ${status.category} = 'open' then 0 else 1 end`, asc(status.sort))
      .limit(1);
    if (!open) throw new TemplateError("not_found");

    const chosen = tpl.tasks.filter((t) => Object.hasOwn(input.tasks, t.id));
    const ids = chosen.map((t) => t.id);
    if (!ids.length) return { folderId: folder.id, created: 0 };
    const full = await tx
      .select({ id: ticket.id, description: ticket.description, priority: ticket.priority, assigneeId: ticket.assigneeId, sort: ticket.sort })
      .from(ticket)
      .where(and(eq(ticket.workspaceId, ws), inArray(ticket.id, ids)));
    const byId = new Map(full.map((r) => [r.id, r]));
    const active = new Set(
      (await tx.select({ userId: membership.userId }).from(membership).where(and(eq(membership.workspaceId, ws), eq(membership.status, "active")))).map((m) => m.userId),
    );

    const idMap = new Map<string, string>();
    for (const t of chosen) {
      const parent = t.parentId ? idMap.get(t.parentId) : null;
      // The parent stayed behind: a subtask cannot stand alone, other types go up one level.
      if (t.parentId && !parent && t.type === "subtask") continue;
      const src = byId.get(t.id)!;
      const due = input.tasks[t.id] ?? null;
      const number = await nextTicketNumber(tx, target.id);
      const [created] = await tx
        .insert(ticket)
        .values({
          workspaceId: ws,
          projectId: target.id,
          number,
          type: t.type,
          parentId: parent ?? null,
          listId: listMap.get(t.listId) ?? null,
          title: t.title,
          description: src.description,
          statusId: open.id,
          priority: src.priority,
          assigneeId: src.assigneeId && active.has(src.assigneeId) ? src.assigneeId : null,
          dueAt: dueDateToTimestamp(due),
          timingRule: t.timingRule,
          sort: src.sort,
          createdBy: actor.userId,
        })
        .returning({ id: ticket.id });
      idMap.set(t.id, created!.id);
      await tx.insert(activity).values({ workspaceId: ws, ticketId: created!.id, actorId: actor.userId, type: "created", payload: { number, type: t.type, template: tpl.name }, via: actor.via ?? "web" });
    }
    const newIds = [...idMap.values()];
    const oldIds = [...idMap.keys()];

    // Key dates: copied tasks hang on the copied key dates (a key date left out drops the link).
    for (const t of chosen) {
      const to = idMap.get(t.id);
      const anchor = t.timingAnchorId ? idMap.get(t.timingAnchorId) : undefined;
      if (to && anchor) await tx.update(ticket).set({ timingAnchorId: anchor }).where(and(eq(ticket.id, to), eq(ticket.workspaceId, ws)));
    }

    // People, tags, custom fields and checklists in bulk.
    const extras = await tx.select({ ticketId: ticketAssignee.ticketId, userId: ticketAssignee.userId }).from(ticketAssignee).where(inArray(ticketAssignee.ticketId, oldIds));
    const extraRows = extras.filter((e) => active.has(e.userId) && byId.get(e.ticketId)?.assigneeId !== e.userId).map((e) => ({ ticketId: idMap.get(e.ticketId)!, workspaceId: ws, userId: e.userId }));
    if (extraRows.length) await tx.insert(ticketAssignee).values(extraRows).onConflictDoNothing();
    const labels = await tx.select({ ticketId: ticketLabel.ticketId, labelId: ticketLabel.labelId }).from(ticketLabel).where(inArray(ticketLabel.ticketId, oldIds));
    if (labels.length) await tx.insert(ticketLabel).values(labels.map((l) => ({ ticketId: idMap.get(l.ticketId)!, labelId: l.labelId, workspaceId: ws }))).onConflictDoNothing();
    const values = await tx.select({ ticketId: ticketFieldValue.ticketId, fieldId: ticketFieldValue.fieldId, value: ticketFieldValue.value }).from(ticketFieldValue).where(inArray(ticketFieldValue.ticketId, oldIds));
    if (values.length) {
      // A field limited to other spaces now also applies to the target space (as the template carries it).
      const fieldIds = [...new Set(values.map((v) => v.fieldId))];
      const limited = await tx.select({ id: customField.id }).from(customField).where(and(eq(customField.workspaceId, ws), inArray(customField.id, fieldIds), eq(customField.allSpaces, false)));
      if (limited.length) await tx.insert(customFieldSpace).values(limited.map((f) => ({ fieldId: f.id, projectId: target.id, workspaceId: ws }))).onConflictDoNothing();
      await tx.insert(ticketFieldValue).values(values.map((v) => ({ ticketId: idMap.get(v.ticketId)!, fieldId: v.fieldId, workspaceId: ws, value: v.value })));
    }
    const checklist = await tx.select({ ticketId: subtask.ticketId, title: subtask.title, sort: subtask.sort }).from(subtask).where(inArray(subtask.ticketId, oldIds));
    if (checklist.length) await tx.insert(subtask).values(checklist.map((c) => ({ workspaceId: ws, ticketId: idMap.get(c.ticketId)!, title: c.title, done: false, sort: c.sort })));

    return { folderId: folder.id, created: newIds.length };
  });
}

/** Template folders of the workspace (for the dialog; the sidebar already knows them). */
export async function listTemplates(workspaceId: string) {
  return db
    .select({ id: spaceFolder.id, name: spaceFolder.name, projectId: spaceFolder.projectId })
    .from(spaceFolder)
    .innerJoin(project, and(eq(project.id, spaceFolder.projectId), isNull(project.archivedAt)))
    .where(and(eq(spaceFolder.workspaceId, workspaceId), eq(spaceFolder.isTemplate, true)))
    .orderBy(asc(spaceFolder.name));
}
