import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { label, ticketLabel } from "@/db/schema";
import type { Tx } from "@/db/queries/workspaces";
import { PALETTE } from "@/lib/palette";

// Workspace-wide labels (ADR 010): one label per name, case-insensitive.

export type LabelRow = { id: string; name: string; color: string };
export type LabelWithCount = LabelRow & { tickets: number };

const norm = (name: string) => name.replace(/\s+/g, " ").trim();

/**
 * Ids of the labels with these names (case-insensitive), creating the missing ones with the next
 * palette colors. Returns lower-case name → id. Safe against concurrent creation of the same name.
 */
export async function ensureLabels(executor: Tx | typeof db, workspaceId: string, names: string[], colorFor?: (name: string, index: number) => string): Promise<Map<string, string>> {
  // First spelling wins ("Neu" before "neu").
  const firsts = new Map<string, string>();
  for (const n of names.map(norm).filter(Boolean)) if (!firsts.has(n.toLowerCase())) firsts.set(n.toLowerCase(), n);
  const wanted = [...firsts.values()];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const load = async () => {
    const rows = await executor
      .select({ id: label.id, name: label.name })
      .from(label)
      .where(and(eq(label.workspaceId, workspaceId), inArray(sql`lower(${label.name})`, wanted.map((n) => n.toLowerCase()))));
    for (const r of rows) out.set(r.name.toLowerCase(), r.id);
  };
  await load();
  const missing = wanted.filter((n) => !out.has(n.toLowerCase()));
  if (missing.length > 0) {
    const [{ count } = { count: 0 }] = await executor.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(label).where(eq(label.workspaceId, workspaceId));
    const colors = Object.values(PALETTE);
    await executor
      .insert(label)
      .values(missing.map((name, i) => ({ workspaceId, name, color: colorFor?.(name, i) ?? colors[(count + i) % colors.length]! })))
      .onConflictDoNothing();
    await load();
  }
  return out;
}

export async function listLabels(workspaceId: string): Promise<LabelRow[]> {
  return db
    .select({ id: label.id, name: label.name, color: label.color })
    .from(label)
    .where(eq(label.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${label.name})`));
}

/** Labels with the number of tickets carrying them (settings page). */
export async function listLabelsWithCounts(workspaceId: string): Promise<LabelWithCount[]> {
  return db
    .select({ id: label.id, name: label.name, color: label.color, tickets: sql<number>`count(${ticketLabel.ticketId})`.mapWith(Number) })
    .from(label)
    .leftJoin(ticketLabel, eq(ticketLabel.labelId, label.id))
    .where(eq(label.workspaceId, workspaceId))
    .groupBy(label.id)
    .orderBy(asc(sql`lower(${label.name})`));
}

export class LabelError extends Error {
  constructor(public readonly code: "not_found" | "name_taken") {
    super(code);
  }
}

/** Creates a label or returns the existing one with the same name (case-insensitive). */
export async function createLabel(workspaceId: string, input: { name: string; color: string }): Promise<LabelRow> {
  const name = norm(input.name);
  const ids = await ensureLabels(db, workspaceId, [name], () => input.color);
  const [row] = await db
    .select({ id: label.id, name: label.name, color: label.color })
    .from(label)
    .where(and(eq(label.id, ids.get(name.toLowerCase())!), eq(label.workspaceId, workspaceId)));
  return row!;
}

/** Rename and/or recolor. A name another label already has is rejected (no silent merge). */
export async function updateLabel(workspaceId: string, labelId: string, input: { name?: string; color?: string }): Promise<LabelRow> {
  const name = input.name === undefined ? undefined : norm(input.name);
  if (name !== undefined) {
    const [clash] = await db
      .select({ id: label.id })
      .from(label)
      .where(and(eq(label.workspaceId, workspaceId), eq(sql`lower(${label.name})`, name.toLowerCase()), sql`${label.id} <> ${labelId}`))
      .limit(1);
    if (clash) throw new LabelError("name_taken");
  }
  const [row] = await db
    .update(label)
    .set({ ...(name !== undefined ? { name } : {}), ...(input.color !== undefined ? { color: input.color } : {}) })
    .where(and(eq(label.id, labelId), eq(label.workspaceId, workspaceId)))
    .returning({ id: label.id, name: label.name, color: label.color });
  if (!row) throw new LabelError("not_found");
  return row;
}

/** Deletes the label; tickets lose it (cascade), nothing else changes. */
export async function deleteLabel(workspaceId: string, labelId: string): Promise<void> {
  const rows = await db.delete(label).where(and(eq(label.id, labelId), eq(label.workspaceId, workspaceId))).returning({ id: label.id });
  if (rows.length === 0) throw new LabelError("not_found");
}
