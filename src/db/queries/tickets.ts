import "server-only";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { activity, attachment, comment, label, membership, notification, project, status, subtask, taskList, ticket, ticketAssignee, ticketGroupAssignee, ticketLabel, ticketListLink, ticketResponsible, user, userGroup } from "@/db/schema";
import { listInSpace } from "@/db/queries/lists";
import type { Tx } from "@/db/queries/workspaces";
import { nextTicketNumber } from "@/db/queries/projects";
import { keyBetween } from "@/lib/fractional";
import { MAX_ATTACHMENTS_PER_TICKET, MAX_DESCRIPTION, MAX_EXTRA_ASSIGNEES, MAX_EXTRA_RESPONSIBLES, MAX_GROUPS_PER_TICKET, MAX_SUBTASKS } from "@/lib/limits";
import type { FieldValues } from "@/lib/custom-fields";
import { setTicketFieldValues } from "@/db/queries/custom-fields";
import { DEFAULT_TICKET_TYPE, hierarchyProblem, type HierarchyProblem, type TicketType } from "@/lib/ticket-hierarchy";
import { dueDateToTimestamp, timestampToDueDate, type TicketPatch } from "@/lib/validation/ticket";
import { dueFromTiming } from "@/lib/timing";
import { projectOwner, ticketVisibleTo } from "@/db/queries/privacy";

/** Serializable ticket as the client sees it. */
export type TicketRow = {
  id: string;
  projectId: string;
  number: number;
  type: TicketType;
  parentId: string | null;
  title: string;
  description: string | null;
  statusId: string;
  /** List inside the space (ADR 018); null = directly in the space. */
  listId: string | null;
  /** Further lists of the space the task also shows in ("Hinzufügen zu", Sprint 12). */
  extraListIds: string[];
  priority: number;
  assigneeId: string | null;
  /** Further people besides the main assignee, in the order they were added. */
  extraAssigneeIds: string[];
  /** Creator; always "Verantwortlich" (ADR 024). Null when the account is gone. */
  createdBy: string | null;
  /** Further responsible people besides the creator, in the order they were added (ADR 024). */
  responsibleIds: string[];
  /** Person groups the task is assigned to (ADR 024). */
  groupIds: string[];
  startDate: string | null;
  dueDate: string | null;
  /** "HH:MM" on the due date (Berlin time); null = all day. */
  dueTime: string | null;
  sort: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  labelIds: string[];
  subtaskTotal: number;
  subtaskDone: number;
  commentCount: number;
  attachmentCount: number;
  /** Custom field values (ADR 017): field id → value; empty fields are missing. */
  fields: FieldValues;
  /** Timing (ADR 022): key date task and the rule in words; null = none. */
  timingAnchorId: string | null;
  timingRule: string | null;
  /** Tasks that hang on this one as their key date. */
  timingFollowers: number;
};

export type Actor = { userId: string; workspaceId: string; via?: "web" | "mcp" | "api" };

export type TicketErrorCode =
  | "not_found"
  | "invalid_status"
  | "invalid_assignee"
  | "invalid_label"
  | "project_archived"
  | "invalid_parent"
  | "checklist_needs_story_or_task"
  | "start_after_due"
  | "too_many_assignees"
  | "too_many_responsibles"
  | "invalid_responsible"
  | "too_many_groups"
  | "invalid_group"
  | "invalid_list"
  | "invalid_timing"
  | "same_space"
  | "merge_too_much"
  | HierarchyProblem;

export class TicketError extends Error {
  constructor(public readonly code: TicketErrorCode) {
    super(code);
  }
}

const HIERARCHY_CODES = ["invalid_parent", "epic_no_parent", "subtask_needs_parent", "parent_must_be_epic", "parent_must_be_story_or_task", "epic_has_children", "has_subtasks"] as const;

/** Maps the database trigger's "ticket_hierarchy:<code>" (concurrent edits) to a TicketError. */
export function asHierarchyError(e: unknown): TicketError | null {
  const message = e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : "";
  const code = message.match(/ticket_hierarchy:(\w+)/)?.[1];
  return code && (HIERARCHY_CODES as readonly string[]).includes(code) ? new TicketError(code as TicketErrorCode) : null;
}

/** Database rules of the ticket row itself (concurrent edits slipping past the app checks). */
function asRuleError(e: unknown): TicketError | null {
  const message = e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : "";
  if (message.includes("max_extra_assignees")) return new TicketError("too_many_assignees");
  if (message.includes("ticket_start_not_after_due")) return new TicketError("start_after_due");
  if (message.includes("ticket_assignee:is_main_assignee")) return new TicketError("invalid_assignee");
  if (message.includes("max_extra_responsibles")) return new TicketError("too_many_responsibles");
  if (message.includes("ticket_responsible:is_creator")) return new TicketError("invalid_responsible");
  if (message.includes("max_groups_per_ticket")) return new TicketError("too_many_groups");
  return null;
}

async function withHierarchyErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw asHierarchyError(e) ?? asRuleError(e) ?? e;
  }
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function selectTickets(executor: Tx | typeof db) {
  return executor
    .select({
      id: ticket.id,
      projectId: ticket.projectId,
      number: ticket.number,
      type: ticket.type,
      parentId: ticket.parentId,
      title: ticket.title,
      description: ticket.description,
      statusId: ticket.statusId,
      listId: ticket.listId,
      priority: ticket.priority,
      assigneeId: ticket.assigneeId,
      extraAssigneeIds: sql<string[]>`coalesce((select array_agg(ta."user_id" order by ta."created_at", ta."user_id") from "ticket_assignee" ta where ta."ticket_id" = "ticket"."id"), '{}')`,
      createdBy: ticket.createdBy,
      responsibleIds: sql<string[]>`coalesce((select array_agg(tr."user_id" order by tr."created_at", tr."user_id") from "ticket_responsible" tr where tr."ticket_id" = "ticket"."id"), '{}')`,
      groupIds: sql<string[]>`coalesce((select array_agg(tg."group_id" order by tg."created_at", tg."group_id") from "ticket_group_assignee" tg where tg."ticket_id" = "ticket"."id"), '{}')`,
      extraListIds: sql<string[]>`coalesce((select array_agg(tl."list_id" order by tl."created_at", tl."list_id") from "ticket_list_link" tl where tl."ticket_id" = "ticket"."id"), '{}')`,
      startAt: ticket.startAt,
      dueAt: ticket.dueAt,
      dueTime: ticket.dueTime,
      sort: ticket.sort,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      completedAt: ticket.completedAt,
      labelIds: sql<string[]>`coalesce(array_agg(${ticketLabel.labelId}) filter (where ${ticketLabel.labelId} is not null), '{}')`,
      // Fully qualified on purpose: drizzle renders bare column names inside sql`` (see Sprint 2 fix).
      subtaskTotal: sql<number>`(select count(*) from "subtask" s where s."ticket_id" = "ticket"."id")`.mapWith(Number),
      subtaskDone: sql<number>`(select count(*) from "subtask" s where s."ticket_id" = "ticket"."id" and s."done")`.mapWith(Number),
      commentCount: sql<number>`(select count(*) from "comment" c where c."ticket_id" = "ticket"."id")`.mapWith(Number),
      attachmentCount: sql<number>`(select count(*) from "attachment" a where a."ticket_id" = "ticket"."id")`.mapWith(Number),
      fields: sql<FieldValues>`coalesce((select jsonb_object_agg(v."field_id", v."value") from "ticket_field_value" v where v."ticket_id" = "ticket"."id"), '{}'::jsonb)`,
      timingAnchorId: ticket.timingAnchorId,
      timingRule: ticket.timingRule,
      timingFollowers: sql<number>`(select count(*) from "ticket" f where f."timing_anchor_id" = "ticket"."id")`.mapWith(Number),
    })
    .from(ticket)
    .leftJoin(ticketLabel, eq(ticketLabel.ticketId, ticket.id))
    .groupBy(ticket.id)
    .$dynamic();
}

function toRow(r: Awaited<ReturnType<ReturnType<typeof selectTickets>["execute"]>>[number]): TicketRow {
  return {
    id: r.id,
    projectId: r.projectId,
    number: r.number,
    type: r.type,
    parentId: r.parentId,
    title: r.title,
    description: r.description,
    statusId: r.statusId,
    listId: r.listId,
    priority: r.priority,
    assigneeId: r.assigneeId,
    extraAssigneeIds: r.extraAssigneeIds,
    createdBy: r.createdBy,
    responsibleIds: r.responsibleIds,
    groupIds: r.groupIds,
    extraListIds: r.extraListIds,
    startDate: timestampToDueDate(r.startAt),
    dueDate: timestampToDueDate(r.dueAt),
    dueTime: r.dueTime,
    sort: r.sort,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    completedAt: iso(r.completedAt),
    labelIds: r.labelIds,
    subtaskTotal: r.subtaskTotal,
    subtaskDone: r.subtaskDone,
    commentCount: r.commentCount,
    attachmentCount: r.attachmentCount,
    fields: r.fields ?? {},
    timingAnchorId: r.timingAnchorId,
    timingRule: r.timingRule,
    timingFollowers: r.timingFollowers,
  };
}

/** All tasks of a space – none when it is someone else's personal list (`viewerId` null: shared spaces only). */
export async function listTickets(workspaceId: string, projectId: string, viewerId: string | null): Promise<TicketRow[]> {
  const rows = await selectTickets(db)
    .where(and(eq(ticket.workspaceId, workspaceId), eq(ticket.projectId, projectId), ticketVisibleTo(workspaceId, viewerId)))
    .orderBy(asc(ticket.sort));
  return rows.map(toRow);
}

/** Tasks of one list (ADR 018), in manual order; `topLevelOnly` leaves out subtasks. */
export async function listTicketsInList(workspaceId: string, listId: string, viewerId: string | null, options: { topLevelOnly?: boolean; openOnly?: boolean; limit?: number; offset?: number } = {}): Promise<TicketRow[]> {
  const rows = await selectTickets(db)
    .where(
      and(
        eq(ticket.workspaceId, workspaceId),
        eq(ticket.listId, listId),
        ticketVisibleTo(workspaceId, viewerId),
        options.topLevelOnly ? sql`${ticket.type} <> 'subtask'` : undefined,
        options.openOnly ? sql`not exists (select 1 from "status" s where s."id" = "ticket"."status_id" and s."category" = 'done')` : undefined,
      ),
    )
    .orderBy(asc(ticket.createdAt), asc(ticket.id))
    .limit(options.limit ?? 100)
    .offset(options.offset ?? 0);
  return rows.map(toRow);
}

/**
 * Deletes a task (ClickUp-compatible API, ADR 020). Its subtasks go with it (trigger, migration 0015);
 * the change log keeps an entry with the task's key and title (ticket_id becomes null, ADR 019).
 */
export async function deleteTicket(actor: Actor, ticketId: string): Promise<{ key: string } | null> {
  return db.transaction(async (tx) => {
    const [cur] = await tx
      .select({ id: ticket.id, number: ticket.number, key: project.key, title: ticket.title, owner: project.ownerUserId })
      .from(ticket)
      .innerJoin(project, eq(project.id, ticket.projectId))
      .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, actor.workspaceId)))
      .for("update", { of: ticket })
      .limit(1);
    if (!cur || !ownerAllows(cur.owner, actor.userId)) return null;
    await log(tx, actor, ticketId, "deleted", { title: cur.title });
    await tx.delete(ticket).where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, actor.workspaceId)));
    return { key: `${cur.key}-${cur.number}` };
  });
}

/**
 * Moves a task with its subtasks into another space ("…" → Verschieben, feedback 2026-11-27, Sprint 11d).
 * Each moved task gets the next number there (MKT-5 → IT-12, the activity keeps the old key); the
 * status carries over by name, else by kind (open/active/done), else the space's first open status.
 * A subtask moved on its own becomes a task there. Key dates (timings) do not cross spaces: links to
 * and from the moved tasks are removed. Comments, attachments, checklist, tags and fields stay.
 */
export async function moveTicketToProject(actor: Actor, ticketId: string, projectId: string, listId: string | null = null): Promise<TicketRow> {
  return withHierarchyErrors(() =>
    db.transaction(async (tx) => {
      const [cur] = await tx
        .select({ id: ticket.id, projectId: ticket.projectId, number: ticket.number, type: ticket.type, parentId: ticket.parentId, statusId: ticket.statusId, assigneeId: ticket.assigneeId, key: project.key, owner: project.ownerUserId })
        .from(ticket)
        .innerJoin(project, eq(project.id, ticket.projectId))
        .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, actor.workspaceId)))
        .for("update", { of: ticket })
        .limit(1);
      if (!cur || !ownerAllows(cur.owner, actor.userId)) throw new TicketError("not_found");
      const [target] = await tx
        .select({ id: project.id, key: project.key, archivedAt: project.archivedAt, owner: project.ownerUserId })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.workspaceId, actor.workspaceId)))
        .limit(1);
      if (!target || !ownerAllows(target.owner, actor.userId)) throw new TicketError("not_found");
      if (target.archivedAt) throw new TicketError("project_archived");
      if (target.id === cur.projectId) throw new TicketError("same_space");
      if (listId && !(await listInSpace(tx, actor.workspaceId, target.id, listId))) throw new TicketError("invalid_list");

      const children = await tx
        .select({ id: ticket.id, number: ticket.number, statusId: ticket.statusId, assigneeId: ticket.assigneeId })
        .from(ticket)
        .where(and(eq(ticket.parentId, cur.id), eq(ticket.workspaceId, actor.workspaceId)));
      const moving = [cur, ...children];
      const ids = moving.map((x) => x.id);
      // A personal list only holds its owner's tasks (ADR 023).
      if (target.owner) {
        const extras = await tx.select({ userId: ticketAssignee.userId }).from(ticketAssignee).where(inArray(ticketAssignee.ticketId, ids));
        assertPersonalPeople(target.owner, [...moving.map((x) => x.assigneeId), ...extras.map((e) => e.userId)]);
      }

      const fromStatuses = await tx.select({ id: status.id, name: status.name, category: status.category }).from(status).where(eq(status.projectId, cur.projectId));
      const toStatuses = await tx
        .select({ id: status.id, name: status.name, category: status.category })
        .from(status)
        .where(eq(status.projectId, target.id))
        .orderBy(sql`case when ${status.category} = 'open' then 0 else 1 end`, asc(status.sort));
      if (toStatuses.length === 0) throw new TicketError("invalid_status");
      const mapStatus = (statusId: string) => {
        const from = fromStatuses.find((x) => x.id === statusId);
        return (
          toStatuses.find((x) => from && x.name.toLocaleLowerCase("de") === from.name.toLocaleLowerCase("de")) ??
          toStatuses.find((x) => from && x.category === from.category) ??
          toStatuses[0]!
        );
      };

      // Further lists belong to the old space.
      await tx.delete(ticketListLink).where(inArray(ticketListLink.ticketId, ids));
      // Timings stay inside a space: drop the links that would cross over.
      await tx.update(ticket).set({ timingAnchorId: null }).where(and(eq(ticket.workspaceId, actor.workspaceId), inArray(ticket.timingAnchorId, ids)));
      await tx.update(ticket).set({ timingAnchorId: null }).where(inArray(ticket.id, ids));

      const [top] = await tx.select({ sort: ticket.sort }).from(ticket).where(eq(ticket.projectId, target.id)).orderBy(asc(ticket.sort)).limit(1);
      for (const [i, x] of moving.entries()) {
        const st = mapStatus(x.statusId);
        const number = await nextTicketNumber(tx, target.id);
        const main = i === 0;
        await tx
          .update(ticket)
          .set({
            projectId: target.id,
            number,
            statusId: st.id,
            listId,
            ...(main ? { parentId: null, ...(cur.type === "subtask" ? { type: "task" as const } : {}), sort: keyBetween(null, top?.sort ?? null) } : {}),
          })
          .where(eq(ticket.id, x.id));
        await log(tx, actor, x.id, "space", { from: `${cur.key}-${x.number}`, to: `${target.key}-${number}` });
      }
      return (await loadTicket(tx, actor.workspaceId, cur.id))!;
    }),
  );
}

/**
 * "Zusammenführen" (Sprint 12, like ClickUp's merge): the other tasks of the same space go into `targetId` –
 * comments, files, checklist, activity, subtasks, tags, people, empty fields and lists move over, their
 * descriptions are appended – and are then deleted. Refused when the result would break a limit.
 */
export async function mergeTickets(actor: Actor, targetId: string, sourceIds: string[]): Promise<TicketRow> {
  const ids = [...new Set(sourceIds)].filter((id) => id !== targetId);
  if (ids.length === 0) throw new TicketError("not_found");
  return withHierarchyErrors(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: ticket.id, projectId: ticket.projectId, number: ticket.number, title: ticket.title, description: ticket.description, parentId: ticket.parentId, assigneeId: ticket.assigneeId, listId: ticket.listId, key: project.key, owner: project.ownerUserId })
        .from(ticket)
        .innerJoin(project, eq(project.id, ticket.projectId))
        .where(and(eq(ticket.workspaceId, actor.workspaceId), inArray(ticket.id, [targetId, ...ids])))
        .for("update", { of: ticket });
      const target = rows.find((r) => r.id === targetId);
      const sources = ids.map((id) => rows.find((r) => r.id === id));
      if (!target || sources.some((s) => !s) || rows.some((r) => !ownerAllows(r.owner, actor.userId))) throw new TicketError("not_found");
      const from = sources as NonNullable<(typeof sources)[number]>[];
      // Same space only; a task is never merged into its own subtask (deleting the parent would take it along).
      if (from.some((s) => s.projectId !== target.projectId)) throw new TicketError("same_space");
      if (target.parentId && ids.includes(target.parentId)) throw new TicketError("invalid_parent");

      const all = [targetId, ...ids];
      const countOf = async (table: typeof subtask | typeof attachment) =>
        Number((await tx.select({ n: sql<number>`count(*)` }).from(table).where(inArray(table.ticketId, all)))[0]?.n ?? 0);
      const extras = await tx.select({ ticketId: ticketAssignee.ticketId, userId: ticketAssignee.userId }).from(ticketAssignee).where(inArray(ticketAssignee.ticketId, all));
      const people = new Set([...from.map((s) => s.assigneeId), ...extras.map((e) => e.userId)].filter((u): u is string => Boolean(u) && u !== target.assigneeId));
      const keyOf = (r: { key: string; number: number }) => `${r.key}-${r.number}`;
      const description = [target.description ?? "", ...from.filter((s) => s.description).map((s) => `---\n**${keyOf(s)} ${s.title}**\n\n${s.description}`)].filter(Boolean).join("\n\n");
      if ((await countOf(subtask)) > MAX_SUBTASKS || (await countOf(attachment)) > MAX_ATTACHMENTS_PER_TICKET || people.size > MAX_EXTRA_ASSIGNEES || description.length > MAX_DESCRIPTION) {
        throw new TicketError("merge_too_much");
      }

      await tx.update(comment).set({ ticketId: targetId }).where(inArray(comment.ticketId, ids));
      await tx.update(attachment).set({ ticketId: targetId }).where(inArray(attachment.ticketId, ids));
      await tx.update(subtask).set({ ticketId: targetId }).where(inArray(subtask.ticketId, ids));
      await tx.update(activity).set({ ticketId: targetId }).where(inArray(activity.ticketId, ids));
      await tx.update(ticket).set({ parentId: targetId }).where(and(eq(ticket.workspaceId, actor.workspaceId), inArray(ticket.parentId, ids)));
      await tx.update(ticket).set({ timingAnchorId: targetId }).where(and(eq(ticket.workspaceId, actor.workspaceId), inArray(ticket.timingAnchorId, ids)));
      await tx.execute(sql`insert into "ticket_label" ("ticket_id", "label_id", "workspace_id")
        select ${targetId}, "label_id", "workspace_id" from "ticket_label" where "ticket_id" in ${ids} on conflict do nothing`);
      await tx.execute(sql`insert into "ticket_field_value" ("ticket_id", "field_id", "workspace_id", "value")
        select distinct on ("field_id") ${targetId}, "field_id", "workspace_id", "value" from "ticket_field_value" where "ticket_id" in ${ids} on conflict do nothing`);
      if (people.size) await tx.insert(ticketAssignee).values([...people].map((userId) => ({ ticketId: targetId, workspaceId: actor.workspaceId, userId }))).onConflictDoNothing();
      // The other tasks' lists: the merged task shows there too.
      const lists = new Set([...from.map((s) => s.listId), ...(await tx.select({ listId: ticketListLink.listId }).from(ticketListLink).where(inArray(ticketListLink.ticketId, ids))).map((l) => l.listId)].filter((l): l is string => Boolean(l) && l !== target.listId));
      if (lists.size) await tx.insert(ticketListLink).values([...lists].map((listId) => ({ ticketId: targetId, listId, projectId: target.projectId, workspaceId: actor.workspaceId }))).onConflictDoNothing();
      if (description !== (target.description ?? "")) await tx.update(ticket).set({ description }).where(eq(ticket.id, targetId));

      await log(tx, actor, targetId, "merged", { from: from.map(keyOf) });
      await tx.delete(ticket).where(and(eq(ticket.workspaceId, actor.workspaceId), inArray(ticket.id, ids)));
      return (await loadTicket(tx, actor.workspaceId, targetId))!;
    }),
  );
}

async function loadTicket(executor: Tx | typeof db, workspaceId: string, ticketId: string): Promise<TicketRow | null> {
  const [row] = await selectTickets(executor).where(and(eq(ticket.workspaceId, workspaceId), eq(ticket.id, ticketId)));
  return row ? toRow(row) : null;
}

export async function getTicket(workspaceId: string, ticketId: string) {
  return loadTicket(db, workspaceId, ticketId);
}

// ---------------------------------------------------------------------------
// Lookups used for validation (always inside the workspace)
// ---------------------------------------------------------------------------

async function statusOf(tx: Tx, workspaceId: string, projectId: string, statusId: string) {
  const [s] = await tx
    .select({ id: status.id, name: status.name, category: status.category })
    .from(status)
    .where(and(eq(status.id, statusId), eq(status.projectId, projectId), eq(status.workspaceId, workspaceId)))
    .limit(1);
  return s ?? null;
}

async function assertAssignee(tx: Tx, workspaceId: string, userId: string | null | undefined) {
  if (!userId) return null;
  const [m] = await tx
    .select({ name: user.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId), eq(membership.status, "active")))
    .limit(1);
  if (!m) throw new TicketError("invalid_assignee");
  return m.name;
}

/** Further people must be active members; returns them without the main assignee, deduplicated. */
async function assertExtraAssignees(tx: Tx, workspaceId: string, ids: string[], mainAssignee: string | null): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== mainAssignee);
  if (wanted.length > MAX_EXTRA_ASSIGNEES) throw new TicketError("too_many_assignees");
  if (wanted.length === 0) return [];
  const active = await tx
    .select({ id: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, wanted)));
  if (active.length !== wanted.length) throw new TicketError("invalid_assignee");
  return wanted;
}

/** Further responsible people (ADR 024): active members, unique, never the creator. */
async function assertResponsibles(tx: Tx, workspaceId: string, ids: string[], creator: string | null): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== creator);
  if (wanted.length > MAX_EXTRA_RESPONSIBLES) throw new TicketError("too_many_responsibles");
  if (wanted.length === 0) return [];
  const active = await tx
    .select({ id: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, wanted)));
  if (active.length !== wanted.length) throw new TicketError("invalid_responsible");
  return wanted;
}

/** Person groups of this workspace (ADR 024), unique. */
async function assertGroups(tx: Tx, workspaceId: string, ids: string[]): Promise<string[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length > MAX_GROUPS_PER_TICKET) throw new TicketError("too_many_groups");
  if (wanted.length === 0) return [];
  const found = await tx.select({ id: userGroup.id }).from(userGroup).where(and(eq(userGroup.workspaceId, workspaceId), inArray(userGroup.id, wanted)));
  if (found.length !== wanted.length) throw new TicketError("invalid_group");
  return wanted;
}

async function groupNames(tx: Tx, workspaceId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.select({ id: userGroup.id, name: userGroup.name }).from(userGroup).where(and(eq(userGroup.workspaceId, workspaceId), inArray(userGroup.id, ids)));
  return ids.map((id) => rows.find((r) => r.id === id)?.name ?? "?");
}

async function userNames(tx: Tx, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids));
  return ids.map((id) => rows.find((r) => r.id === id)?.name ?? "?");
}

/** Personal list (ADR 023): only its owner may touch it. */
function ownerAllows(owner: string | null | undefined, userId: string) {
  return owner === null || owner === userId;
}

/** Personal list (ADR 023): only its owner can be responsible – nobody else may learn of the task. */
function assertPersonalPeople(owner: string | null, ids: Array<string | null | undefined>) {
  if (owner && ids.some((id) => id && id !== owner)) throw new TicketError("invalid_assignee");
}

/** Start day must not lie after the due day (both date-only strings, so string order works). */
function assertStartDue(startDate: string | null, dueDate: string | null) {
  if (startDate && dueDate && startDate > dueDate) throw new TicketError("start_after_due");
}

async function userName(tx: Tx, userId: string | null) {
  if (!userId) return null;
  const [u] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  return u?.name ?? null;
}

/** In-app notifications for other people (never for the actor). Inbox: Sprint 7. */
async function notify(tx: Tx, actor: Actor, ticketId: string, userIds: Array<string | null | undefined>, type: string, payload: Record<string, unknown> = {}) {
  const targets = [...new Set(userIds.filter((u): u is string => Boolean(u) && u !== actor.userId))];
  if (targets.length === 0) return;
  const active = await tx
    .select({ id: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, actor.workspaceId), eq(membership.status, "active"), inArray(membership.userId, targets)));
  if (active.length === 0) return;
  await tx.insert(notification).values(active.map((m) => ({ userId: m.id, workspaceId: actor.workspaceId, ticketId, actorId: actor.userId, type, payload })));
}

async function log(tx: Tx, actor: Actor, ticketId: string, type: string, payload: Record<string, unknown> = {}) {
  await tx.insert(activity).values({ workspaceId: actor.workspaceId, ticketId, actorId: actor.userId, type, payload, via: actor.via ?? "web" });
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/** "MKT-12" of a ticket in the workspace (for activity entries), or null. */
async function ticketKeyOf(tx: Tx, workspaceId: string, ticketId: string | null): Promise<string | null> {
  if (!ticketId) return null;
  const [r] = await tx
    .select({ key: project.key, number: ticket.number })
    .from(ticket)
    .innerJoin(project, eq(project.id, ticket.projectId))
    .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, workspaceId)))
    .limit(1);
  return r ? `${r.key}-${r.number}` : null;
}

/**
 * Validates the final place of a ticket in the hierarchy (own parent and all children) and
 * throws a TicketError with a readable code. `ticketId` null: a new ticket without children.
 */
async function assertHierarchy(tx: Tx, workspaceId: string, projectId: string, ticketId: string | null, type: TicketType, parentId: string | null) {
  let parentType: TicketType | null = null;
  if (parentId) {
    if (parentId === ticketId) throw new TicketError("invalid_parent");
    const [p] = await tx
      .select({ type: ticket.type })
      .from(ticket)
      .where(and(eq(ticket.id, parentId), eq(ticket.projectId, projectId), eq(ticket.workspaceId, workspaceId)))
      .for("share")
      .limit(1);
    if (!p) throw new TicketError("invalid_parent");
    parentType = p.type;
  }
  const children = ticketId
    ? await tx.select({ type: ticket.type }).from(ticket).where(and(eq(ticket.parentId, ticketId), eq(ticket.workspaceId, workspaceId)))
    : [];
  const problem = hierarchyProblem(type, parentType, children.map((c) => c.type));
  if (problem) throw new TicketError(problem);
}

export type NewTicket = {
  projectId: string;
  title: string;
  statusId?: string;
  priority?: number;
  assigneeId?: string | null;
  extraAssigneeIds?: string[];
  startDate?: string | null;
  dueDate?: string | null;
  type?: TicketType;
  parentId?: string | null;
  /** List in the space (ADR 018). Omitted: a subtask goes to its parent's list, others directly into the space. */
  listId?: string | null;
};

export async function createTicket(actor: Actor, input: NewTicket): Promise<TicketRow> {
  return withHierarchyErrors(() =>
    db.transaction(async (tx) => {
      const id = await insertTicket(tx, actor, input);
      return (await loadTicket(tx, actor.workspaceId, id))!;
    }),
  );
}

async function insertTicket(tx: Tx, actor: Actor, input: NewTicket): Promise<string> {
  {
    const [p] = await tx
      .select({ id: project.id, archivedAt: project.archivedAt, owner: project.ownerUserId })
      .from(project)
      .where(and(eq(project.id, input.projectId), eq(project.workspaceId, actor.workspaceId)))
      .limit(1);
    if (!p || !ownerAllows(p.owner, actor.userId)) throw new TicketError("not_found");
    assertPersonalPeople(p.owner, [input.assigneeId, ...(input.extraAssigneeIds ?? [])]);
    // In a personal list a new task is its owner's (so it shows under "Meine Aufgaben", as in ClickUp).
    if (p.owner && !input.assigneeId) input = { ...input, assigneeId: p.owner };
    if (p.archivedAt) throw new TicketError("project_archived");

    let statusRow = input.statusId ? await statusOf(tx, actor.workspaceId, p.id, input.statusId) : null;
    if (input.statusId && !statusRow) throw new TicketError("invalid_status");
    if (!statusRow) {
      // Default: first "open" status, else the first status of the project.
      const [first] = await tx
        .select({ id: status.id, name: status.name, category: status.category })
        .from(status)
        .where(and(eq(status.projectId, p.id), eq(status.workspaceId, actor.workspaceId)))
        .orderBy(sql`case when ${status.category} = 'open' then 0 else 1 end`, asc(status.sort))
        .limit(1);
      if (!first) throw new TicketError("invalid_status");
      statusRow = first;
    }
    await assertAssignee(tx, actor.workspaceId, input.assigneeId);
    const extras = await assertExtraAssignees(tx, actor.workspaceId, input.extraAssigneeIds ?? [], input.assigneeId ?? null);
    assertStartDue(input.startDate ?? null, input.dueDate ?? null);
    const type = input.type ?? DEFAULT_TICKET_TYPE;
    const parentId = input.parentId ?? null;
    await assertHierarchy(tx, actor.workspaceId, p.id, null, type, parentId);
    let listId = input.listId ?? null;
    if (listId && !(await listInSpace(tx, actor.workspaceId, p.id, listId))) throw new TicketError("invalid_list");
    if (input.listId === undefined && parentId) {
      const [parent] = await tx.select({ listId: ticket.listId }).from(ticket).where(and(eq(ticket.id, parentId), eq(ticket.workspaceId, actor.workspaceId))).limit(1);
      listId = parent?.listId ?? null;
    }

    // New tickets go to the top of the manual order.
    const [top] = await tx
      .select({ sort: ticket.sort })
      .from(ticket)
      .where(and(eq(ticket.projectId, p.id), eq(ticket.workspaceId, actor.workspaceId)))
      .orderBy(asc(ticket.sort))
      .limit(1);
    const number = await nextTicketNumber(tx, p.id);
    const [created] = await tx
      .insert(ticket)
      .values({
        workspaceId: actor.workspaceId,
        projectId: p.id,
        number,
        type,
        parentId,
        listId,
        title: input.title,
        statusId: statusRow.id,
        priority: input.priority ?? 0,
        assigneeId: input.assigneeId ?? null,
        startAt: dueDateToTimestamp(input.startDate ?? null),
        dueAt: dueDateToTimestamp(input.dueDate ?? null),
        sort: keyBetween(null, top?.sort ?? null),
        createdBy: actor.userId,
        completedAt: statusRow.category === "done" ? new Date() : null,
      })
      .returning({ id: ticket.id });
    await log(tx, actor, created!.id, "created", { number, type, ...(parentId ? { parent: await ticketKeyOf(tx, actor.workspaceId, parentId) } : {}) });
    if (extras.length > 0) await tx.insert(ticketAssignee).values(extras.map((userId) => ({ ticketId: created!.id, workspaceId: actor.workspaceId, userId })));
    await notify(tx, actor, created!.id, [input.assigneeId, ...extras], "assigned");
    return created!.id;
  }
}

/**
 * "In Unteraufgabe umwandeln": turns a checklist item into a ticket of type subtask under the
 * item's ticket (only stories and tasks) and removes the item. Title, person, due date and the
 * done state (first "done" status) carry over.
 */
export async function convertChecklistItem(actor: Actor, checklistItemId: string): Promise<TicketRow> {
  return withHierarchyErrors(() =>
    db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(subtask)
        .where(and(eq(subtask.id, checklistItemId), eq(subtask.workspaceId, actor.workspaceId)))
        .for("update")
        .limit(1);
      if (!item) throw new TicketError("not_found");
      const [parent] = await tx
        .select({ id: ticket.id, projectId: ticket.projectId, type: ticket.type })
        .from(ticket)
        .where(and(eq(ticket.id, item.ticketId), eq(ticket.workspaceId, actor.workspaceId)))
        .for("update")
        .limit(1);
      if (!parent) throw new TicketError("not_found");
      if (parent.type !== "story" && parent.type !== "task" && parent.type !== "milestone") throw new TicketError("checklist_needs_story_or_task");
      const owner = (await projectOwner(tx, actor.workspaceId, parent.projectId)) ?? null;
      if (!ownerAllows(owner, actor.userId)) throw new TicketError("not_found");

      const [doneStatus] = item.done
        ? await tx
            .select({ id: status.id })
            .from(status)
            .where(and(eq(status.projectId, parent.projectId), eq(status.workspaceId, actor.workspaceId), eq(status.category, "done")))
            .orderBy(asc(status.sort))
            .limit(1)
        : [];
      // A person who left the workspace is dropped instead of failing the conversion.
      // In a personal list only its owner can be responsible (ADR 023).
      const [assignee] = item.assigneeId && (!owner || item.assigneeId === owner)
        ? await tx
            .select({ id: membership.userId })
            .from(membership)
            .where(and(eq(membership.workspaceId, actor.workspaceId), eq(membership.userId, item.assigneeId), eq(membership.status, "active")))
            .limit(1)
        : [];
      const id = await insertTicket(tx, actor, {
        projectId: parent.projectId,
        title: item.title,
        type: "subtask",
        parentId: parent.id,
        statusId: doneStatus?.id,
        assigneeId: assignee?.id ?? null,
        dueDate: timestampToDueDate(item.dueAt),
      });
      await tx.delete(subtask).where(eq(subtask.id, item.id));
      await log(tx, actor, parent.id, "checklist_converted", { title: item.title, key: await ticketKeyOf(tx, actor.workspaceId, id) });
      await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, parent.id));
      return (await loadTicket(tx, actor.workspaceId, id))!;
    }),
  );
}

// ---------------------------------------------------------------------------
// Update (single field set, with activity per changed field)
// ---------------------------------------------------------------------------

async function extraAssigneesOf(tx: Tx, ticketId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: ticketAssignee.userId })
    .from(ticketAssignee)
    .where(eq(ticketAssignee.ticketId, ticketId))
    .orderBy(asc(ticketAssignee.createdAt), asc(ticketAssignee.userId));
  return rows.map((r) => r.id);
}

export async function updateTicket(actor: Actor, ticketId: string, patch: TicketPatch): Promise<TicketRow> {
  return withHierarchyErrors(() => updateTicketTx(actor, ticketId, patch));
}

/** The key date task for a timing: same space, not the task itself and not hanging on it (no loop). */
async function timingAnchor(tx: Tx, workspaceId: string, projectId: string, ticketId: string, anchorId: string) {
  const [a] = await tx
    .select({ id: ticket.id, title: ticket.title, dueAt: ticket.dueAt, anchorOf: ticket.timingAnchorId })
    .from(ticket)
    .where(and(eq(ticket.id, anchorId), eq(ticket.workspaceId, workspaceId), eq(ticket.projectId, projectId)))
    .limit(1);
  if (!a || a.id === ticketId || a.anchorOf === ticketId) throw new TicketError("invalid_timing");
  return a;
}

/**
 * After a key date moved (ADR 022, "mitverschieben?"): tasks hanging on it whose due date still
 * follows their rule from the old date `from` move to the date the rule gives now. Dates changed by
 * hand and rules that cannot be computed stay. Returns how many moved.
 */
export async function shiftTimingFollowers(actor: Actor, anchorId: string, from: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [anchor] = await tx
      .select({ id: ticket.id, title: ticket.title, dueAt: ticket.dueAt, projectId: ticket.projectId })
      .from(ticket)
      .where(and(eq(ticket.id, anchorId), eq(ticket.workspaceId, actor.workspaceId)))
      .limit(1);
    if (!anchor || !ownerAllows(await projectOwner(tx, actor.workspaceId, anchor.projectId), actor.userId)) throw new TicketError("not_found");
    const to = timestampToDueDate(anchor.dueAt);
    if (!to || to === from) return 0;
    const followers = await tx
      .select({ id: ticket.id, dueAt: ticket.dueAt, startAt: ticket.startAt, rule: ticket.timingRule })
      .from(ticket)
      .where(and(eq(ticket.timingAnchorId, anchorId), eq(ticket.workspaceId, actor.workspaceId)))
      .for("update");
    let moved = 0;
    for (const f of followers) {
      const due = timestampToDueDate(f.dueAt);
      const was = dueFromTiming(from, f.rule, anchor.title);
      const next = dueFromTiming(to, f.rule, anchor.title);
      if (!was || !next || due !== was || next === due) continue;
      // A start day after the new due date would break the rule start ≤ due: it moves along.
      const start = timestampToDueDate(f.startAt);
      await tx
        .update(ticket)
        .set({ dueAt: dueDateToTimestamp(next), ...(start && start > next ? { startAt: dueDateToTimestamp(next) } : {}) })
        .where(and(eq(ticket.id, f.id), eq(ticket.workspaceId, actor.workspaceId)));
      await log(tx, actor, f.id, "due", { from: due, to: next, timing: anchor.title });
      moved++;
    }
    return moved;
  });
}

async function updateTicketTx(actor: Actor, ticketId: string, patchIn: TicketPatch): Promise<TicketRow> {
  let patch = patchIn;
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(ticket)
      .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, actor.workspaceId)))
      .for("update")
      .limit(1);
    if (!current) throw new TicketError("not_found");
    const owner = (await projectOwner(tx, actor.workspaceId, current.projectId)) ?? null;
    if (!ownerAllows(owner, actor.userId)) throw new TicketError("not_found");
    assertPersonalPeople(owner, [patch.assigneeId, ...(patch.extraAssigneeIds ?? []), ...(patch.responsibleIds ?? [])]);
    // A group would show a private task to its members.
    if (owner && patch.groupIds?.length) throw new TicketError("invalid_group");

    const set: Partial<typeof ticket.$inferInsert> = {};

    // Timing (ADR 022): a new key date or rule sets the due date by the rule, unless this patch sets one.
    const nextAnchor = patch.timingAnchorId !== undefined ? patch.timingAnchorId : current.timingAnchorId;
    const nextRule = patch.timingRule !== undefined ? patch.timingRule : current.timingRule;
    if (nextAnchor !== current.timingAnchorId || nextRule !== current.timingRule) {
      const anchor = nextAnchor ? await timingAnchor(tx, actor.workspaceId, current.projectId, ticketId, nextAnchor) : null;
      set.timingAnchorId = nextAnchor;
      set.timingRule = nextRule;
      const describe = (rule: string | null, anchorTitle: string | null) => rule || anchorTitle || null;
      const before = current.timingAnchorId ? (await timingAnchor(tx, actor.workspaceId, current.projectId, ticketId, current.timingAnchorId).catch(() => null))?.title ?? null : null;
      await log(tx, actor, ticketId, "timing", { from: describe(current.timingRule, before), to: describe(nextRule, anchor?.title ?? null) });
      if (patch.dueDate === undefined && anchor) {
        const due = dueFromTiming(timestampToDueDate(anchor.dueAt), nextRule, anchor.title);
        if (due) patch = { ...patch, dueDate: due };
      }
    }

    if (patch.title !== undefined && patch.title !== current.title) {
      set.title = patch.title;
      await log(tx, actor, ticketId, "title", { from: current.title, to: patch.title });
    }
    if (patch.description !== undefined && patch.description !== current.description) {
      set.description = patch.description;
      await log(tx, actor, ticketId, "description");
    }
    if (patch.statusId !== undefined && patch.statusId !== current.statusId) {
      const next = await statusOf(tx, actor.workspaceId, current.projectId, patch.statusId);
      if (!next) throw new TicketError("invalid_status");
      const prev = await statusOf(tx, actor.workspaceId, current.projectId, current.statusId);
      set.statusId = next.id;
      if (next.category === "done" && prev?.category !== "done") set.completedAt = new Date();
      if (next.category !== "done") set.completedAt = null;
      await log(tx, actor, ticketId, "status", { from: prev?.name ?? null, to: next.name });
      // "Statuswechsel bei eigenen Tickets": assignees and creator hear about it.
      const people = patch.extraAssigneeIds ?? (await extraAssigneesOf(tx, ticketId));
      await notify(tx, actor, ticketId, [patch.assigneeId !== undefined ? patch.assigneeId : current.assigneeId, ...people, current.createdBy], "status", { to: next.name });
    }
    if (patch.priority !== undefined && patch.priority !== current.priority) {
      set.priority = patch.priority;
      await log(tx, actor, ticketId, "priority", { from: current.priority, to: patch.priority });
    }
    if (patch.assigneeId !== undefined && patch.assigneeId !== current.assigneeId) {
      const toName = await assertAssignee(tx, actor.workspaceId, patch.assigneeId);
      set.assigneeId = patch.assigneeId;
      await log(tx, actor, ticketId, "assignee", { from: await userName(tx, current.assigneeId), to: toName });
      await notify(tx, actor, ticketId, [patch.assigneeId], "assigned");
    }
    const nextStart = patch.startDate !== undefined ? patch.startDate : timestampToDueDate(current.startAt);
    const nextDue = patch.dueDate !== undefined ? patch.dueDate : timestampToDueDate(current.dueAt);
    assertStartDue(nextStart, nextDue);
    if (patch.startDate !== undefined && patch.startDate !== timestampToDueDate(current.startAt)) {
      set.startAt = dueDateToTimestamp(patch.startDate);
      await log(tx, actor, ticketId, "start", { from: timestampToDueDate(current.startAt), to: patch.startDate });
    }
    if (patch.dueDate !== undefined && patch.dueDate !== timestampToDueDate(current.dueAt)) {
      set.dueAt = dueDateToTimestamp(patch.dueDate);
      await log(tx, actor, ticketId, "due", { from: timestampToDueDate(current.dueAt), to: patch.dueDate });
      // Like ClickUp (feedback 2026-12-03): the people of the task hear of a new due date.
      const people = patch.extraAssigneeIds ?? (await extraAssigneesOf(tx, ticketId));
      await notify(tx, actor, ticketId, [patch.assigneeId !== undefined ? patch.assigneeId : current.assigneeId, ...people], "due_changed", { due: patch.dueDate });
    }
    // The time belongs to a due date: without a date there is no time.
    const nextTime = nextDue === null ? null : patch.dueTime !== undefined ? patch.dueTime : current.dueTime;
    if (nextTime !== current.dueTime) {
      set.dueTime = nextTime;
      if (patch.dueTime !== undefined) await log(tx, actor, ticketId, "due_time", { from: current.dueTime, to: nextTime });
    }

    // Type and parent are checked together: the final state must follow the hierarchy rules
    // for the ticket and for every child under it.
    const nextType = patch.type ?? current.type;
    const nextParent = patch.parentId !== undefined ? patch.parentId : current.parentId;
    if (nextType !== current.type || nextParent !== current.parentId) {
      await assertHierarchy(tx, actor.workspaceId, current.projectId, ticketId, nextType, nextParent);
      if (nextType !== current.type) {
        set.type = nextType;
        await log(tx, actor, ticketId, "type", { from: current.type, to: nextType });
      }
      if (nextParent !== current.parentId) {
        set.parentId = nextParent;
        await log(tx, actor, ticketId, "parent", {
          from: await ticketKeyOf(tx, actor.workspaceId, current.parentId),
          to: await ticketKeyOf(tx, actor.workspaceId, nextParent),
        });
      }
    }

    // List inside the space (ADR 018): subtasks move along, like in ClickUp.
    if (patch.listId !== undefined && patch.listId !== current.listId) {
      if (patch.listId && !(await listInSpace(tx, actor.workspaceId, current.projectId, patch.listId))) throw new TicketError("invalid_list");
      set.listId = patch.listId;
      const names = await tx
        .select({ id: taskList.id, name: taskList.name })
        .from(taskList)
        .where(and(eq(taskList.workspaceId, actor.workspaceId), inArray(taskList.id, [current.listId, patch.listId].filter((x): x is string => Boolean(x)))));
      const nameOf = (id: string | null) => (id ? (names.find((n) => n.id === id)?.name ?? null) : null);
      await log(tx, actor, ticketId, "list", { from: nameOf(current.listId), to: nameOf(patch.listId) });
      await tx
        .update(ticket)
        .set({ listId: patch.listId })
        .where(and(eq(ticket.parentId, ticketId), eq(ticket.workspaceId, actor.workspaceId), eq(ticket.type, "subtask")));
    }

    // "Hinzufügen zu" (Sprint 12): further lists of the same space; the task's own list is never one of them.
    const homeList = patch.listId !== undefined ? patch.listId : current.listId;
    const links = await tx.select({ listId: ticketListLink.listId }).from(ticketListLink).where(eq(ticketListLink.ticketId, ticketId));
    const have = links.map((l) => l.listId);
    const want = patch.extraListIds !== undefined ? [...new Set(patch.extraListIds)].filter((id) => id !== homeList) : have.filter((id) => id !== homeList);
    const added = want.filter((id) => !have.includes(id));
    const removed = have.filter((id) => !want.includes(id));
    if (added.length || removed.length) {
      for (const id of added) if (!(await listInSpace(tx, actor.workspaceId, current.projectId, id))) throw new TicketError("invalid_list");
      if (removed.length) await tx.delete(ticketListLink).where(and(eq(ticketListLink.ticketId, ticketId), inArray(ticketListLink.listId, removed)));
      if (added.length) await tx.insert(ticketListLink).values(added.map((listId) => ({ ticketId, listId, projectId: current.projectId, workspaceId: actor.workspaceId })));
      // Only what the person asked for is logged (moving the home list into a linked one just drops the link).
      if (patch.extraListIds !== undefined) {
        const names = await tx.select({ id: taskList.id, name: taskList.name }).from(taskList).where(and(eq(taskList.workspaceId, actor.workspaceId), inArray(taskList.id, [...added, ...removed])));
        const nameOf = (id: string) => names.find((n) => n.id === id)?.name ?? "?";
        await log(tx, actor, ticketId, "lists", { added: added.map(nameOf), removed: removed.map(nameOf) });
      }
    }

    // Reordering is not logged – it is not a change of the ticket's content.
    if (patch.sort !== undefined && patch.sort !== current.sort) set.sort = patch.sort;

    if (Object.keys(set).length > 0) {
      await tx.update(ticket).set(set).where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, actor.workspaceId)));
    }

    if (patch.extraAssigneeIds !== undefined || (patch.assigneeId !== undefined && patch.assigneeId !== current.assigneeId)) {
      const mainAssignee = patch.assigneeId !== undefined ? patch.assigneeId : current.assigneeId;
      const existing = await extraAssigneesOf(tx, ticketId);
      // After the row update: the insert trigger compares with the stored main assignee.
      // Without a new list, only the new main assignee leaves the list (also done by a trigger).
      const wanted = await assertExtraAssignees(tx, actor.workspaceId, patch.extraAssigneeIds ?? existing, mainAssignee);
      const added = wanted.filter((id) => !existing.includes(id));
      const removed = existing.filter((id) => !wanted.includes(id));
      if (removed.length > 0) await tx.delete(ticketAssignee).where(and(eq(ticketAssignee.ticketId, ticketId), inArray(ticketAssignee.userId, removed)));
      if (added.length > 0) await tx.insert(ticketAssignee).values(added.map((userId) => ({ ticketId, workspaceId: actor.workspaceId, userId })));
      // Moving someone to main assignee is already logged as "assignee"; only real changes here.
      const loggedRemoved = removed.filter((id) => id !== mainAssignee);
      if (added.length > 0 || loggedRemoved.length > 0) {
        await log(tx, actor, ticketId, "assignees", { added: await userNames(tx, added), removed: await userNames(tx, loggedRemoved) });
        if (Object.keys(set).length === 0) await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, ticketId));
      }
      await notify(tx, actor, ticketId, added, "assigned");
    }

    // "Verantwortlich" (ADR 024): the creator always counts; only the further people change.
    if (patch.responsibleIds !== undefined) {
      const existing = (await tx.select({ id: ticketResponsible.userId }).from(ticketResponsible).where(eq(ticketResponsible.ticketId, ticketId))).map((r) => r.id);
      const wanted = await assertResponsibles(tx, actor.workspaceId, patch.responsibleIds, current.createdBy);
      const added = wanted.filter((id) => !existing.includes(id));
      const removed = existing.filter((id) => !wanted.includes(id));
      if (removed.length > 0) await tx.delete(ticketResponsible).where(and(eq(ticketResponsible.ticketId, ticketId), inArray(ticketResponsible.userId, removed)));
      if (added.length > 0) await tx.insert(ticketResponsible).values(added.map((userId) => ({ ticketId, workspaceId: actor.workspaceId, userId })));
      if (added.length > 0 || removed.length > 0) {
        await log(tx, actor, ticketId, "responsibles", { added: await userNames(tx, added), removed: await userNames(tx, removed) });
        if (Object.keys(set).length === 0) await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, ticketId));
      }
    }

    // Person groups (ADR 024).
    if (patch.groupIds !== undefined) {
      const existing = (await tx.select({ id: ticketGroupAssignee.groupId }).from(ticketGroupAssignee).where(eq(ticketGroupAssignee.ticketId, ticketId))).map((r) => r.id);
      const wanted = await assertGroups(tx, actor.workspaceId, patch.groupIds);
      const added = wanted.filter((id) => !existing.includes(id));
      const removed = existing.filter((id) => !wanted.includes(id));
      if (removed.length > 0) await tx.delete(ticketGroupAssignee).where(and(eq(ticketGroupAssignee.ticketId, ticketId), inArray(ticketGroupAssignee.groupId, removed)));
      if (added.length > 0) await tx.insert(ticketGroupAssignee).values(added.map((groupId) => ({ ticketId, workspaceId: actor.workspaceId, groupId })));
      if (added.length > 0 || removed.length > 0) {
        await log(tx, actor, ticketId, "groups", { added: await groupNames(tx, actor.workspaceId, added), removed: await groupNames(tx, actor.workspaceId, removed) });
        if (Object.keys(set).length === 0) await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, ticketId));
      }
    }

    if (patch.labelIds !== undefined) {
      const wanted = [...new Set(patch.labelIds)];
      if (wanted.length > 0) {
        const valid = await tx
          .select({ id: label.id })
          .from(label)
          .where(and(inArray(label.id, wanted), eq(label.workspaceId, actor.workspaceId)));
        if (valid.length !== wanted.length) throw new TicketError("invalid_label");
      }
      const existing = (await tx.select({ id: ticketLabel.labelId }).from(ticketLabel).where(eq(ticketLabel.ticketId, ticketId))).map((r) => r.id);
      const added = wanted.filter((id) => !existing.includes(id));
      const removed = existing.filter((id) => !wanted.includes(id));
      if (removed.length > 0) await tx.delete(ticketLabel).where(and(eq(ticketLabel.ticketId, ticketId), inArray(ticketLabel.labelId, removed)));
      if (added.length > 0) await tx.insert(ticketLabel).values(added.map((labelId) => ({ ticketId, labelId, workspaceId: actor.workspaceId })));
      if (added.length > 0 || removed.length > 0) {
        const names = await tx.select({ id: label.id, name: label.name }).from(label).where(inArray(label.id, [...added, ...removed]));
        const nameOf = (id: string) => names.find((n) => n.id === id)?.name ?? "?";
        await log(tx, actor, ticketId, "labels", { added: added.map(nameOf), removed: removed.map(nameOf) });
      }
      if (Object.keys(set).length === 0) await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, ticketId));
    }

    if (patch.fields !== undefined) {
      const changed = await setTicketFieldValues(tx, actor, { id: ticketId, projectId: current.projectId }, patch.fields);
      // Field changes go to "Andere" in the inbox, like ClickUp (feedback 2026-12-03).
      if (changed.length) {
        const people = [patch.assigneeId !== undefined ? patch.assigneeId : current.assigneeId, ...(patch.extraAssigneeIds ?? (await extraAssigneesOf(tx, ticketId))), current.createdBy];
        for (const c of changed) await notify(tx, actor, ticketId, people, "field", { field: c.field, to: c.to });
      }
    }

    return (await loadTicket(tx, actor.workspaceId, ticketId))!;
  });
}

// ---------------------------------------------------------------------------
// Activity, labels, members
// ---------------------------------------------------------------------------

export type ActivityRow = { id: string; type: string; payload: Record<string, unknown>; via: string; createdAt: string; actorName: string | null };

export async function listActivity(workspaceId: string, ticketId: string): Promise<ActivityRow[]> {
  const rows = await db
    .select({ id: activity.id, type: activity.type, payload: activity.payload, via: activity.via, createdAt: activity.createdAt, actorName: user.name })
    .from(activity)
    .leftJoin(user, eq(user.id, activity.actorId))
    .where(and(eq(activity.workspaceId, workspaceId), eq(activity.ticketId, ticketId)))
    .orderBy(desc(activity.createdAt))
    .limit(100);
  return rows.map((r) => ({ ...r, payload: (r.payload ?? {}) as Record<string, unknown>, createdAt: r.createdAt.toISOString() }));
}

export type { LabelRow } from "@/db/queries/labels";

export type MemberOption = { id: string; name: string; image: string | null };

export async function listAssignableMembers(workspaceId: string): Promise<MemberOption[]> {
  return db
    .select({ id: user.id, name: user.name, image: user.image })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active")))
    .orderBy(asc(user.name));
}

export type MyTask = {
  id: string;
  key: string;
  title: string;
  priority: number;
  dueDate: string | null;
  statusName: string;
  statusColor: string;
  projectKey: string;
  projectName: string;
  projectColor: string;
};

/**
 * Open tickets assigned to a user across all active projects of the workspace (KONZEPT §2.4).
 * `viewerId`: who looks – someone else's personal list stays out (ADR 023).
 */
export async function listMyTasks(workspaceId: string, userId: string, viewerId: string): Promise<MyTask[]> {
  const rows = await db
    .select({
      id: ticket.id,
      number: ticket.number,
      title: ticket.title,
      priority: ticket.priority,
      dueAt: ticket.dueAt,
      statusName: status.name,
      statusColor: status.color,
      projectKey: project.key,
      projectName: project.name,
      projectColor: project.color,
    })
    .from(ticket)
    .innerJoin(status, eq(status.id, ticket.statusId))
    .innerJoin(project, eq(project.id, ticket.projectId))
    .where(
      and(
        eq(ticket.workspaceId, workspaceId),
        or(
          eq(ticket.assigneeId, userId),
          sql`exists (select 1 from "ticket_assignee" ta where ta."ticket_id" = "ticket"."id" and ta."user_id" = ${userId})`,
          // Tasks of the person's groups (ADR 024, e.g. everything assigned to "Grafik").
          sql`exists (select 1 from "ticket_group_assignee" tg join "user_group_member" gm on gm."group_id" = tg."group_id" where tg."ticket_id" = "ticket"."id" and gm."user_id" = ${userId})`,
        ),
        sql`${status.category} <> 'done'`,
        isNull(project.archivedAt),
        ticketVisibleTo(workspaceId, viewerId),
      ),
    )
    .orderBy(sql`${ticket.dueAt} asc nulls last`, desc(ticket.priority), asc(ticket.createdAt));
  return rows.map((r) => ({
    id: r.id,
    key: `${r.projectKey}-${r.number}`,
    title: r.title,
    priority: r.priority,
    dueDate: timestampToDueDate(r.dueAt),
    statusName: r.statusName,
    statusColor: r.statusColor,
    projectKey: r.projectKey,
    projectName: r.projectName,
    projectColor: r.projectColor,
  }));
}
