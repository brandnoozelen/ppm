import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { membership, ticketGroupAssignee, userGroup, userGroupMember } from "@/db/schema";
import type { Tx } from "@/db/queries/workspaces";
import { MAX_GROUP_NAME, MAX_GROUPS_PER_WORKSPACE } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";

// Person groups (ADR 024), like ClickUp's user groups ("Grafik"): a name, a color and members of
// the workspace. Tasks can be assigned to a group; every member sees them under "Meine Aufgaben".

export type GroupRow = { id: string; name: string; color: string; memberIds: string[] };
export type GroupWithCount = GroupRow & { tickets: number };

export class GroupError extends Error {
  constructor(public readonly code: "not_found" | "name_taken" | "too_many" | "invalid_member") {
    super(code);
  }
}

const norm = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, MAX_GROUP_NAME).trim();
const COLORS = Object.values(PALETTE);

function selectGroups(executor: Tx | typeof db, workspaceId: string) {
  return executor
    .select({
      id: userGroup.id,
      name: userGroup.name,
      color: userGroup.color,
      // Only active members count; someone who left keeps the row but drops out of the group.
      memberIds: sql<string[]>`coalesce((select array_agg(gm."user_id" order by gm."created_at", gm."user_id") from "user_group_member" gm join "membership" m on m."user_id" = gm."user_id" and m."workspace_id" = gm."workspace_id" and m."status" = 'active' where gm."group_id" = "user_group"."id"), '{}')`,
    })
    .from(userGroup)
    .where(eq(userGroup.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${userGroup.name})`));
}

export async function listGroups(workspaceId: string): Promise<GroupRow[]> {
  return selectGroups(db, workspaceId);
}

/** Groups with the number of tasks assigned to them (settings page). */
export async function listGroupsWithCounts(workspaceId: string): Promise<GroupWithCount[]> {
  const [groups, counts] = await Promise.all([
    listGroups(workspaceId),
    db
      .select({ groupId: ticketGroupAssignee.groupId, n: sql<number>`count(*)`.mapWith(Number) })
      .from(ticketGroupAssignee)
      .where(eq(ticketGroupAssignee.workspaceId, workspaceId))
      .groupBy(ticketGroupAssignee.groupId),
  ]);
  const byId = new Map(counts.map((c) => [c.groupId, c.n]));
  return groups.map((g) => ({ ...g, tickets: byId.get(g.id) ?? 0 }));
}

async function assertMembers(executor: Tx | typeof db, workspaceId: string, ids: string[]): Promise<string[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return [];
  const active = await executor
    .select({ id: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, wanted)));
  if (active.length !== wanted.length) throw new GroupError("invalid_member");
  return wanted;
}

function isUniqueViolation(e: unknown) {
  const text = e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : "";
  return text.includes("user_group_workspace_name_ci");
}

export async function createGroup(workspaceId: string, input: { name: string; color?: string; memberIds?: string[] }): Promise<GroupRow> {
  const name = norm(input.name);
  return db.transaction(async (tx) => {
    const [{ count } = { count: 0 }] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(userGroup).where(eq(userGroup.workspaceId, workspaceId));
    if (count >= MAX_GROUPS_PER_WORKSPACE) throw new GroupError("too_many");
    const members = await assertMembers(tx, workspaceId, input.memberIds ?? []);
    let id: string;
    try {
      const [row] = await tx
        .insert(userGroup)
        .values({ workspaceId, name, color: input.color ?? COLORS[count % COLORS.length]! })
        .returning({ id: userGroup.id });
      id = row!.id;
    } catch (e) {
      if (isUniqueViolation(e)) throw new GroupError("name_taken");
      throw e;
    }
    if (members.length) await tx.insert(userGroupMember).values(members.map((userId) => ({ groupId: id, workspaceId, userId })));
    const rows = await selectGroups(tx, workspaceId);
    return rows.find((g) => g.id === id)!;
  });
}

export async function updateGroup(workspaceId: string, groupId: string, input: { name?: string; color?: string; memberIds?: string[] }): Promise<void> {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select({ id: userGroup.id }).from(userGroup).where(and(eq(userGroup.id, groupId), eq(userGroup.workspaceId, workspaceId))).limit(1);
    if (!cur) throw new GroupError("not_found");
    const set: Partial<typeof userGroup.$inferInsert> = {};
    if (input.name !== undefined) set.name = norm(input.name);
    if (input.color !== undefined) set.color = input.color;
    if (Object.keys(set).length) {
      try {
        await tx.update(userGroup).set(set).where(and(eq(userGroup.id, groupId), eq(userGroup.workspaceId, workspaceId)));
      } catch (e) {
        if (isUniqueViolation(e)) throw new GroupError("name_taken");
        throw e;
      }
    }
    if (input.memberIds !== undefined) {
      const wanted = await assertMembers(tx, workspaceId, input.memberIds);
      const have = (await tx.select({ id: userGroupMember.userId }).from(userGroupMember).where(eq(userGroupMember.groupId, groupId))).map((r) => r.id);
      const removed = have.filter((id) => !wanted.includes(id));
      const added = wanted.filter((id) => !have.includes(id));
      if (removed.length) await tx.delete(userGroupMember).where(and(eq(userGroupMember.groupId, groupId), inArray(userGroupMember.userId, removed)));
      if (added.length) await tx.insert(userGroupMember).values(added.map((userId) => ({ groupId, workspaceId, userId })));
    }
  });
}

/** Deletes the group; its task assignments go with it (the tasks stay). */
export async function deleteGroup(workspaceId: string, groupId: string): Promise<void> {
  const gone = await db.delete(userGroup).where(and(eq(userGroup.id, groupId), eq(userGroup.workspaceId, workspaceId))).returning({ id: userGroup.id });
  if (!gone.length) throw new GroupError("not_found");
}

/**
 * Groups by name for the ClickUp sync (case-insensitive), creating missing ones; members are set
 * to the given ones when a group is created and added (never removed) when it exists – people
 * added by hand stay. Returns lower-case name → id. Groups beyond the limit are left out.
 */
export async function ensureGroups(workspaceId: string, groups: Array<{ name: string; color: string | null; memberIds: string[] }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const g of groups) {
    const name = norm(g.name);
    if (!name || out.has(name.toLowerCase())) continue;
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: userGroup.id })
        .from(userGroup)
        .where(and(eq(userGroup.workspaceId, workspaceId), eq(sql`lower(${userGroup.name})`, name.toLowerCase())))
        .limit(1);
      let id = existing?.id;
      if (!id) {
        const [{ count } = { count: 0 }] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(userGroup).where(eq(userGroup.workspaceId, workspaceId));
        if (count >= MAX_GROUPS_PER_WORKSPACE) return;
        const color = g.color && /^#[0-9a-f]{6}$/i.test(g.color) ? g.color.toUpperCase() : COLORS[count % COLORS.length]!;
        const [row] = await tx.insert(userGroup).values({ workspaceId, name, color }).onConflictDoNothing().returning({ id: userGroup.id });
        id = row?.id;
        if (!id) return;
      }
      const members = [...new Set(g.memberIds)];
      if (members.length) {
        const active = await tx
          .select({ id: membership.userId })
          .from(membership)
          .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, members)));
        if (active.length) await tx.insert(userGroupMember).values(active.map((m) => ({ groupId: id!, workspaceId, userId: m.id }))).onConflictDoNothing();
      }
      out.set(name.toLowerCase(), id);
    });
  }
  return out;
}
