import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { externalRef, fieldMapping, integration, membership, project, spaceFolder, status, taskList, user, workspace } from "@/db/schema";
import { listFields } from "@/db/queries/custom-fields";
import type { TicketRow } from "@/db/queries/tickets";
import { appliesTo, type FieldDef, type FieldValue } from "@/lib/custom-fields";
import { env } from "@/lib/env";
import { sharedProject } from "@/db/queries/privacy";

// ClickUp-compatible API (ADR 020): the read side – ids old and new, workspace context and the
// ClickUp JSON shapes the B2B portal reads. Ids: an item that came from ClickUp keeps its ClickUp
// id (external_ref), everything created in PPM answers with its PPM id; both are accepted.

export type CompatEntity = "space" | "folder" | "list" | "task" | "field";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Workspace of the caller with what every answer needs. */
export type CompatContext = {
  workspaceId: string;
  slug: string;
  name: string;
  color: string;
  /** Team id the portal knows: the ClickUp team of the connected integration, else the workspace id. */
  teamId: string;
  userId: string;
};

export async function compatContext(workspaceId: string, userId: string): Promise<CompatContext | null> {
  const [ws] = await db.select({ id: workspace.id, slug: workspace.slug, name: workspace.name, color: workspace.color }).from(workspace).where(eq(workspace.id, workspaceId)).limit(1);
  if (!ws) return null;
  const [integ] = await db
    .select({ config: integration.config })
    .from(integration)
    .where(and(eq(integration.workspaceId, workspaceId), eq(integration.provider, "clickup")))
    .limit(1);
  const accountId = (integ?.config as { accountId?: string } | undefined)?.accountId;
  return { workspaceId: ws.id, slug: ws.slug, name: ws.name, color: ws.color, teamId: accountId || ws.id, userId };
}

export const isTeam = (ctx: CompatContext, teamId: string) => teamId === ctx.teamId || teamId === ctx.workspaceId;

/**
 * Local id for an id from the portal: a PPM id of this workspace, or a ClickUp id seen in the import.
 * Spaces, folders and lists of personal lists (ADR 023) do not exist here – not even for their owner.
 */
export async function resolveId(ctx: CompatContext, entity: CompatEntity, id: string): Promise<string | null> {
  const local = await resolveAnyId(ctx, entity, id);
  if (!local || entity === "task" || entity === "field") return local;
  const shared = async (rows: Promise<Array<{ id: string }>>) => ((await rows)[0]?.id ?? null);
  if (entity === "space") return shared(db.select({ id: project.id }).from(project).where(and(eq(project.id, local), eq(project.workspaceId, ctx.workspaceId), sharedProject)).limit(1));
  if (entity === "folder") return shared(db.select({ id: spaceFolder.id }).from(spaceFolder).innerJoin(project, eq(project.id, spaceFolder.projectId)).where(and(eq(spaceFolder.id, local), eq(spaceFolder.workspaceId, ctx.workspaceId), sharedProject)).limit(1));
  return shared(db.select({ id: taskList.id }).from(taskList).innerJoin(project, eq(project.id, taskList.projectId)).where(and(eq(taskList.id, local), eq(taskList.workspaceId, ctx.workspaceId), sharedProject)).limit(1));
}

async function resolveAnyId(ctx: CompatContext, entity: CompatEntity, id: string): Promise<string | null> {
  if (!id || id.length > 100) return null;
  const [ref] = await db
    .select({ localId: externalRef.localId })
    .from(externalRef)
    .where(and(eq(externalRef.workspaceId, ctx.workspaceId), eq(externalRef.entityType, entity), eq(externalRef.externalId, id)))
    .limit(1);
  if (ref) return ref.localId;
  if (!UUID.test(id)) return null;
  // Tasks and fields: checked by their own queries (workspace-scoped).
  if (entity === "task" || entity === "field") return id;
  const exists = async (rows: Promise<Array<{ id: string }>>) => ((await rows)[0]?.id ?? null);
  if (entity === "space") return exists(db.select({ id: project.id }).from(project).where(and(eq(project.id, id), eq(project.workspaceId, ctx.workspaceId))).limit(1));
  if (entity === "folder") return exists(db.select({ id: spaceFolder.id }).from(spaceFolder).where(and(eq(spaceFolder.id, id), eq(spaceFolder.workspaceId, ctx.workspaceId))).limit(1));
  return exists(db.select({ id: taskList.id }).from(taskList).where(and(eq(taskList.id, id), eq(taskList.workspaceId, ctx.workspaceId))).limit(1));
}

/** Ids to show: the ClickUp id where the item came from ClickUp, else the PPM id. */
export async function publicIds(ctx: CompatContext, entity: CompatEntity, localIds: string[]): Promise<Map<string, string>> {
  const out = new Map(localIds.map((id) => [id, id]));
  if (!localIds.length) return out;
  const refs = await db
    .select({ localId: externalRef.localId, externalId: externalRef.externalId })
    .from(externalRef)
    .where(and(eq(externalRef.workspaceId, ctx.workspaceId), eq(externalRef.entityType, entity), inArray(externalRef.localId, [...new Set(localIds)])));
  // Prefer the real ClickUp id over a name key from the CSV import ("name:…").
  for (const r of refs) if (!r.externalId.startsWith("name:") && !r.externalId.startsWith("csv:")) out.set(r.localId, r.externalId);
  return out;
}

// ---------------------------------------------------------------------------
// People: ClickUp user ids (from the confirmed person mapping) or PPM user ids
// ---------------------------------------------------------------------------

export type CompatPerson = { localId: string; id: string | number; username: string; email: string; image: string | null };

export async function compatPeople(ctx: CompatContext): Promise<CompatPerson[]> {
  const [members, mapped] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, email: user.email, image: user.image })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.userId))
      .where(and(eq(membership.workspaceId, ctx.workspaceId), eq(membership.status, "active")))
      .orderBy(asc(user.name)),
    db
      .select({ externalValue: fieldMapping.externalValue, localValue: fieldMapping.localValue })
      .from(fieldMapping)
      .where(and(eq(fieldMapping.workspaceId, ctx.workspaceId), eq(fieldMapping.kind, "user"))),
  ]);
  const clickUpId = new Map<string, string>();
  for (const m of mapped) if (m.localValue && /^\d+$/.test(m.externalValue)) clickUpId.set(m.localValue, m.externalValue);
  return members.map((m) => {
    const old = clickUpId.get(m.id);
    return { localId: m.id, id: old ? Number(old) : m.id, username: m.name, email: m.email, image: m.image };
  });
}

/** Local user id for an id from the portal (ClickUp user id, PPM user id or e-mail); null = unknown. */
export function personById(people: CompatPerson[], id: unknown): string | null {
  const key = String(id ?? "").trim().toLowerCase();
  if (!key) return null;
  return people.find((p) => String(p.id).toLowerCase() === key || p.localId.toLowerCase() === key || p.email.toLowerCase() === key)?.localId ?? null;
}

export const userJson = (p: CompatPerson) => ({
  id: p.id,
  username: p.username,
  email: p.email,
  color: null,
  initials: p.username
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase(),
  profilePicture: p.image,
});

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

export const statusType = (category: string) => (category === "done" ? "closed" : category === "open" ? "open" : "custom");

export async function spaceStatuses(workspaceId: string, projectId: string) {
  return db
    .select({ id: status.id, name: status.name, color: status.color, category: status.category, sort: status.sort })
    .from(status)
    .where(and(eq(status.workspaceId, workspaceId), eq(status.projectId, projectId)))
    .orderBy(asc(status.sort));
}

export async function listSpaces(ctx: CompatContext) {
  const rows = await db
    .select({ id: project.id, name: project.name, key: project.key, color: project.color })
    .from(project)
    .where(and(eq(project.workspaceId, ctx.workspaceId), isNull(project.archivedAt), sharedProject))
    .orderBy(asc(project.sort));
  const ids = await publicIds(ctx, "space", rows.map((r) => r.id));
  return Promise.all(
    rows.map(async (r) => ({
      id: ids.get(r.id)!,
      name: r.name,
      color: r.color,
      private: false,
      archived: false,
      statuses: (await spaceStatuses(ctx.workspaceId, r.id)).map((s, i) => ({ id: s.id, status: s.name, type: statusType(s.category), orderindex: i, color: s.color })),
    })),
  );
}

type ListLite = { id: string; name: string; folderId: string | null; projectId: string };

async function listsJson(ctx: CompatContext, lists: ListLite[], folders: Map<string, { id: string; name: string }>, spaces: Map<string, { id: string; name: string }>) {
  const ids = await publicIds(ctx, "list", lists.map((l) => l.id));
  const counts = new Map<string, number>();
  if (lists.length) {
    const rows = await db.execute<{ list_id: string; n: number }>(sql`select list_id, count(*)::int as n from ticket where workspace_id = ${ctx.workspaceId} and list_id in (${sql.join(lists.map((l) => sql`${l.id}`), sql`, `)}) group by list_id`);
    for (const r of rows) counts.set(r.list_id, Number(r.n));
  }
  return lists.map((l, i) => ({
    id: ids.get(l.id)!,
    name: l.name,
    orderindex: i,
    task_count: counts.get(l.id) ?? 0,
    archived: false,
    folder: l.folderId && folders.get(l.folderId) ? { ...folders.get(l.folderId)!, hidden: false, access: true } : { id: "", name: "hidden", hidden: true, access: true },
    space: spaces.get(l.projectId) ?? { id: "", name: "" },
  }));
}

/** Folders of a space with their lists (GET /space/{id}/folder). */
export async function foldersOfSpace(ctx: CompatContext, projectId: string) {
  const [p] = await db.select({ id: project.id, name: project.name }).from(project).where(and(eq(project.id, projectId), eq(project.workspaceId, ctx.workspaceId), sharedProject)).limit(1);
  if (!p) return null;
  const folders = await db.select({ id: spaceFolder.id, name: spaceFolder.name }).from(spaceFolder).where(and(eq(spaceFolder.projectId, projectId), eq(spaceFolder.workspaceId, ctx.workspaceId))).orderBy(asc(spaceFolder.sort));
  const lists = await db.select({ id: taskList.id, name: taskList.name, folderId: taskList.folderId, projectId: taskList.projectId }).from(taskList).where(and(eq(taskList.projectId, projectId), eq(taskList.workspaceId, ctx.workspaceId))).orderBy(asc(taskList.sort));
  const [folderIds, spaceIds] = await Promise.all([publicIds(ctx, "folder", folders.map((f) => f.id)), publicIds(ctx, "space", [p.id])]);
  const spaceRef = new Map([[p.id, { id: spaceIds.get(p.id)!, name: p.name }]]);
  const folderRef = new Map(folders.map((f) => [f.id, { id: folderIds.get(f.id)!, name: f.name }]));
  const all = await listsJson(ctx, lists, folderRef, spaceRef);
  const byLocal = new Map(lists.map((l, i) => [l.id, all[i]!]));
  return {
    folders: folders.map((f, i) => {
      const inside = lists.filter((l) => l.folderId === f.id).map((l) => byLocal.get(l.id)!);
      return { id: folderIds.get(f.id)!, name: f.name, orderindex: i, hidden: false, archived: false, space: spaceRef.get(p.id)!, task_count: String(inside.reduce((n, l) => n + l.task_count, 0)), lists: inside };
    }),
    loose: lists.filter((l) => !l.folderId).map((l) => byLocal.get(l.id)!),
  };
}

/** Lists of a folder (GET /folder/{id}/list). */
export async function listsOfFolder(ctx: CompatContext, folderId: string) {
  const [f] = await db.select({ id: spaceFolder.id, projectId: spaceFolder.projectId }).from(spaceFolder).where(and(eq(spaceFolder.id, folderId), eq(spaceFolder.workspaceId, ctx.workspaceId))).limit(1);
  if (!f) return null;
  const all = await foldersOfSpace(ctx, f.projectId);
  const [pub] = [...(await publicIds(ctx, "folder", [folderId])).values()];
  return all?.folders.find((x) => x.id === pub) ?? null;
}

/** One list with its space and folder (task answers, GET /list/{id}). */
export async function listInfo(ctx: CompatContext, listId: string) {
  const [l] = await db
    .select({ id: taskList.id, name: taskList.name, folderId: taskList.folderId, projectId: taskList.projectId, folderName: spaceFolder.name, spaceName: project.name })
    .from(taskList)
    .innerJoin(project, eq(project.id, taskList.projectId))
    .leftJoin(spaceFolder, eq(spaceFolder.id, taskList.folderId))
    .where(and(eq(taskList.id, listId), eq(taskList.workspaceId, ctx.workspaceId), sharedProject))
    .limit(1);
  return l ?? null;
}

// ---------------------------------------------------------------------------
// Tasks and custom fields in ClickUp's shape
// ---------------------------------------------------------------------------

const PRIORITIES: Record<number, { id: string; priority: string; color: string }> = {
  4: { id: "1", priority: "urgent", color: "#f50000" },
  3: { id: "2", priority: "high", color: "#f8ae00" },
  2: { id: "3", priority: "normal", color: "#6fddff" },
  1: { id: "4", priority: "low", color: "#d8d8d8" },
};

/** ClickUp priority (1 urgent … 4 low, null = none) → local (4 urgent … 1 low, 0 none). */
export function localPriority(v: unknown): number | null {
  if (v === null) return 0;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? 5 - n : null;
}

const CLICKUP_TYPE: Record<string, string> = { text: "text", number: "number", date: "date", checkbox: "checkbox", url: "url", select: "drop_down", multi_select: "labels", people: "users" };

const dayMs = (day: string | null) => (day ? String(Date.parse(`${day}T00:00:00Z`)) : null);

function fieldJson(f: FieldDef, value: FieldValue | undefined, people: CompatPerson[]) {
  const type = f.type === "number" && f.config.unit === "€" ? "currency" : CLICKUP_TYPE[f.type]!;
  const typeConfig =
    f.type === "select"
      ? { default: 0, placeholder: null, options: f.options.map((o, i) => ({ id: o.id, name: o.name, color: o.color, orderindex: i })) }
      : f.type === "multi_select"
        ? { options: f.options.map((o) => ({ id: o.id, label: o.name, color: o.color })) }
        : type === "currency"
          ? { precision: f.config.decimals ?? 2, currency_type: "EUR" }
          : f.type === "number" && f.config.decimals !== undefined
            ? { precision: f.config.decimals }
            : {};
  const base = { id: f.id, name: f.name, type, type_config: typeConfig, date_created: null, hide_from_guests: false, required: false };
  if (value === undefined) return base;
  let v: unknown = value;
  if (f.type === "select") v = f.options.findIndex((o) => o.id === value);
  else if (f.type === "number") v = String(value);
  else if (f.type === "date") v = dayMs(String(value));
  else if (f.type === "checkbox") v = value === true ? "true" : undefined;
  else if (f.type === "people") v = (value as string[]).map((id) => people.find((p) => p.localId === id)).filter(Boolean).map((p) => userJson(p!));
  return v === undefined || v === -1 ? base : { ...base, value: v };
}

export type TaskContext = {
  people: CompatPerson[];
  fields: FieldDef[];
  /** Per request: spaces, statuses and lists are read once even for 100 tasks. */
  cache: Map<string, Promise<unknown>>;
};

export async function taskContext(ctx: CompatContext): Promise<TaskContext> {
  const [people, fields] = await Promise.all([compatPeople(ctx), listFields(ctx.workspaceId)]);
  return { people, fields, cache: new Map() };
}

function cached<T>(tc: TaskContext, key: string, load: () => Promise<T>): Promise<T> {
  if (!tc.cache.has(key)) tc.cache.set(key, load());
  return tc.cache.get(key) as Promise<T>;
}

/** One task as ClickUp's GET /task/{id} returns it (the parts the portal and similar clients read). */
export async function taskJson(ctx: CompatContext, tc: TaskContext, t: TicketRow) {
  const [p] = await cached(tc, `p:${t.projectId}`, () => db.select({ id: project.id, key: project.key, name: project.name }).from(project).where(eq(project.id, t.projectId)).limit(1));
  const statuses = await cached(tc, `s:${t.projectId}`, () => spaceStatuses(ctx.workspaceId, t.projectId));
  const st = statuses.find((s) => s.id === t.statusId);
  const list = t.listId ? await cached(tc, `l:${t.listId}`, () => listInfo(ctx, t.listId!)) : null;
  const [taskIds, parentIds, listIds, folderIds, spaceIds, labelRows] = await Promise.all([
    publicIds(ctx, "task", [t.id]),
    publicIds(ctx, "task", t.parentId ? [t.parentId] : []),
    list ? cached(tc, `li:${list.id}`, () => publicIds(ctx, "list", [list.id])) : Promise.resolve(new Map<string, string>()),
    list?.folderId ? cached(tc, `fi:${list.folderId}`, () => publicIds(ctx, "folder", [list.folderId!])) : Promise.resolve(new Map<string, string>()),
    cached(tc, `si:${t.projectId}`, () => publicIds(ctx, "space", [t.projectId])),
    t.labelIds.length ? db.execute<{ name: string; color: string }>(sql`select name, color from label where id in (${sql.join(t.labelIds.map((id) => sql`${id}`), sql`, `)}) order by lower(name)`) : Promise.resolve([]),
  ]);
  const key = `${p!.key}-${t.number}`;
  const person = (id: string | null) => (id ? tc.people.find((x) => x.localId === id) : undefined);
  const assignees = [t.assigneeId, ...t.extraAssigneeIds].map(person).filter((x): x is CompatPerson => Boolean(x)).map(userJson);
  const ms = (iso: string | null) => (iso ? String(Date.parse(iso)) : null);
  return {
    id: taskIds.get(t.id)!,
    custom_id: key,
    name: t.title,
    text_content: t.description ?? "",
    description: t.description ?? "",
    markdown_description: t.description ?? "",
    status: st ? { id: st.id, status: st.name, color: st.color, type: statusType(st.category), orderindex: statuses.indexOf(st) } : null,
    orderindex: t.sort,
    date_created: ms(t.createdAt),
    date_updated: ms(t.updatedAt),
    date_closed: ms(t.completedAt),
    date_done: ms(t.completedAt),
    archived: false,
    creator: null,
    assignees,
    watchers: [],
    checklists: [],
    tags: [...labelRows].map((l) => ({ name: l.name, tag_fg: l.color, tag_bg: l.color })),
    parent: t.parentId ? parentIds.get(t.parentId)! : null,
    priority: PRIORITIES[t.priority] ? { ...PRIORITIES[t.priority]!, orderindex: PRIORITIES[t.priority]!.id } : null,
    due_date: dayMs(t.dueDate),
    start_date: dayMs(t.startDate),
    time_estimate: null,
    custom_fields: tc.fields.filter((f) => appliesTo(f, t.projectId)).map((f) => fieldJson(f, t.fields[f.id], tc.people)),
    list: list ? { id: listIds.get(list.id)!, name: list.name, access: true } : null,
    folder: list?.folderId ? { id: folderIds.get(list.folderId)!, name: list.folderName ?? "", hidden: false, access: true } : { id: "", name: "hidden", hidden: true, access: true },
    space: { id: spaceIds.get(t.projectId)! },
    url: `${env.APP_URL}/${ctx.slug}/p/${p!.key}?t=${key}`,
  };
}
