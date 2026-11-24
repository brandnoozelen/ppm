import "server-only";
import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { project, ticket } from "@/db/schema";

// Personal lists (ADR 023): a space with project.owner_user_id is private – only that person sees
// it and its tasks, admins included. Every read and write of space or task data goes through one
// of these checks; reads for others (dashboard, export, change log, the ClickUp API) leave
// personal spaces out entirely.

type Executor = Pick<typeof db, "select">;

/** Drizzle condition on `project`: shared spaces plus the viewer's own personal space. */
export function projectVisibleTo(userId: string): SQL {
  return or(isNull(project.ownerUserId), eq(project.ownerUserId, userId))!;
}

/** Drizzle condition on `project`: shared spaces only (views for everyone, APIs for others). */
export const sharedProject: SQL = isNull(project.ownerUserId);

/** Raw SQL: ids of the personal spaces in a workspace that `userId` must not see (all of them without a user). */
export function hiddenProjectIds(workspaceId: string, userId: string | null): SQL {
  return userId
    ? sql`(select hp.id from project hp where hp.workspace_id = ${workspaceId} and hp.owner_user_id is not null and hp.owner_user_id <> ${userId})`
    : sql`(select hp.id from project hp where hp.workspace_id = ${workspaceId} and hp.owner_user_id is not null)`;
}

/** Drizzle condition on `ticket`: the task's space is visible to `userId` (null = shared spaces only). */
export function ticketVisibleTo(workspaceId: string, userId: string | null): SQL {
  return sql`${ticket.projectId} not in ${hiddenProjectIds(workspaceId, userId)}`;
}

/** Owner of a space: undefined = no such space in the workspace, null = shared space. */
export async function projectOwner(exec: Executor, workspaceId: string, projectId: string): Promise<string | null | undefined> {
  const [row] = await exec.select({ owner: project.ownerUserId }).from(project).where(and(eq(project.id, projectId), eq(project.workspaceId, workspaceId))).limit(1);
  return row ? row.owner : undefined;
}

export async function canSeeProject(exec: Executor, workspaceId: string, userId: string, projectId: string): Promise<boolean> {
  const owner = await projectOwner(exec, workspaceId, projectId);
  return owner !== undefined && (owner === null || owner === userId);
}

export async function canSeeTicket(exec: Executor, workspaceId: string, userId: string, ticketId: string): Promise<boolean> {
  const [row] = await exec
    .select({ owner: project.ownerUserId })
    .from(ticket)
    .innerJoin(project, eq(project.id, ticket.projectId))
    .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, workspaceId)))
    .limit(1);
  return Boolean(row) && (row!.owner === null || row!.owner === userId);
}

/** True when the task sits in someone's personal space (owner id), else null. */
export async function ticketOwner(exec: Executor, workspaceId: string, ticketId: string): Promise<string | null> {
  const [row] = await exec
    .select({ owner: project.ownerUserId })
    .from(ticket)
    .innerJoin(project, eq(project.id, ticket.projectId))
    .where(and(eq(ticket.id, ticketId), eq(ticket.workspaceId, workspaceId)))
    .limit(1);
  return row?.owner ?? null;
}
