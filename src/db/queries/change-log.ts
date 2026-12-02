import "server-only";
import { and, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { activity } from "@/db/schema";
import type { Tx } from "@/db/queries/workspaces";
import { CHANGE_LOG_EXPORT_MAX, CHANGE_LOG_PAGE, CHANGE_LOG_RETENTION_DAYS } from "@/lib/limits";

// Change log (ADR 019): who changed what and when – tasks (every activity row) and the structure
// around them (spaces, statuses, groups, folders, lists, fields, tags, members). One table with the
// task activity; entries keep a readable subject and the person's name, so they outlive both.

export type ChangeEntity = "space" | "status" | "group" | "folder" | "list" | "field" | "tag" | "member" | "team";

export type ChangeInput = {
  workspaceId: string;
  actorId: string;
  entity: ChangeEntity;
  /** Space the change belongs to, if any. */
  projectId?: string | null;
  /** Readable name of what changed (space, status, list …) at the time of the change. */
  subject: string;
  /** created, renamed, updated, deleted, archived, restored, invited, role, removed … */
  type: string;
  payload?: Record<string, unknown>;
};

/** Writes one structural change. `exec` lets callers log inside their transaction. */
export async function logChange(input: ChangeInput, exec: Tx | typeof db = db) {
  await exec.insert(activity).values({
    workspaceId: input.workspaceId,
    ticketId: null,
    actorId: input.actorId,
    entity: input.entity,
    projectId: input.projectId ?? null,
    subject: input.subject.slice(0, 600),
    type: input.type.slice(0, 50),
    payload: input.payload ?? {},
  });
}

export type ChangeRow = {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  entity: string;
  projectId: string | null;
  subject: string | null;
  ticketId: string | null;
  type: string;
  payload: Record<string, unknown>;
  via: string;
};

export type ChangeFilter = { projectId?: string; actorId?: string; from?: string; to?: string; before?: { at: string; id: string } };

function where(workspaceId: string, f: ChangeFilter) {
  return and(
    eq(activity.workspaceId, workspaceId),
    // Personal lists (ADR 023) stay private – also after their space is gone (only shared spaces remain listed).
    sql`(${activity.projectId} is null or ${activity.projectId} in (select sp.id from project sp where sp.workspace_id = ${workspaceId} and sp.owner_user_id is null))`,
    f.projectId ? eq(activity.projectId, f.projectId) : undefined,
    f.actorId ? eq(activity.actorId, f.actorId) : undefined,
    // Days in Berlin time, both inclusive.
    f.from ? gte(activity.createdAt, sql`(${f.from}::date)::timestamp at time zone 'Europe/Berlin'`) : undefined,
    f.to ? lt(activity.createdAt, sql`((${f.to}::date + 1)::timestamp at time zone 'Europe/Berlin')`) : undefined,
    f.before ? or(lt(activity.createdAt, new Date(f.before.at)), and(eq(activity.createdAt, new Date(f.before.at)), lt(activity.id, f.before.id))) : undefined,
  );
}

const columns = {
  id: activity.id,
  createdAt: activity.createdAt,
  actorId: activity.actorId,
  actorName: activity.actorName,
  entity: activity.entity,
  projectId: activity.projectId,
  subject: activity.subject,
  ticketId: activity.ticketId,
  type: activity.type,
  payload: activity.payload,
  via: activity.via,
};

const toRow = (r: { createdAt: Date; payload: unknown } & Omit<ChangeRow, "createdAt" | "payload">): ChangeRow => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  payload: (r.payload ?? {}) as Record<string, unknown>,
});

/** Newest first, one page; `next` continues after the last row (keyset, stable while new rows arrive). */
export async function listChanges(workspaceId: string, filter: ChangeFilter = {}): Promise<{ rows: ChangeRow[]; next: { at: string; id: string } | null }> {
  const rows = await db
    .select(columns)
    .from(activity)
    .where(where(workspaceId, filter))
    .orderBy(desc(activity.createdAt), desc(activity.id))
    .limit(CHANGE_LOG_PAGE + 1);
  const page = rows.slice(0, CHANGE_LOG_PAGE).map(toRow);
  const last = page.at(-1);
  return { rows: page, next: rows.length > CHANGE_LOG_PAGE && last ? { at: last.createdAt, id: last.id } : null };
}

/** All matching rows for the CSV export (newest first, capped). */
export async function exportChanges(workspaceId: string, filter: ChangeFilter = {}): Promise<ChangeRow[]> {
  const rows = await db.select(columns).from(activity).where(where(workspaceId, filter)).orderBy(desc(activity.createdAt), desc(activity.id)).limit(CHANGE_LOG_EXPORT_MAX);
  return rows.map(toRow);
}

/** People who appear in the log (for the filter), by name. */
export async function changeActors(workspaceId: string): Promise<Array<{ id: string; name: string }>> {
  const rows = await db.execute<{ actor_id: string; name: string }>(sql`
    select distinct on (actor_id) actor_id, coalesce(actor_name, '?') as name from ${activity}
    where workspace_id = ${workspaceId} and actor_id is not null order by actor_id, created_at desc`);
  return [...rows].map((r) => ({ id: r.actor_id, name: r.name })).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** Retention: entries older than CHANGE_LOG_RETENTION_DAYS go (privacy, decided 19.11.2026). */
export async function deleteOldChanges(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - CHANGE_LOG_RETENTION_DAYS * 86_400_000);
  const gone = await db.delete(activity).where(lt(activity.createdAt, cutoff)).returning({ id: activity.id });
  return gone.length;
}

/** Changed values between two snapshots: { key: { from, to } } for the given keys. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>, keys: Array<keyof T & string>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of keys) {
    if (!(k in after)) continue;
    const from = before[k] ?? null;
    const to = after[k] ?? null;
    if (JSON.stringify(from) !== JSON.stringify(to)) out[k] = { from, to };
  }
  return out;
}

/** Name, colour and icon of a space as it is now (before a change), or null. */
export async function spaceSnapshot(workspaceId: string, projectId: string) {
  const [row] = await db.execute<{ name: string; color: string; icon: string | null; folder: string | null }>(sql`
    select p.name, p.color, p.icon, f.name as folder from "project" p left join "folder" f on f.id = p.folder_id
    where p.id = ${projectId} and p.workspace_id = ${workspaceId} limit 1`);
  return row ?? null;
}

/** Display name of a person, or null (change log subjects). */
export async function personName(userId: string): Promise<string | null> {
  const [row] = await db.execute<{ name: string; email: string }>(sql`select name, email from "user" where id = ${userId} limit 1`);
  return row ? row.name || row.email : null;
}
