import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { activity, customField, customFieldSpace, membership, project, ticket, ticketFieldValue, user } from "@/db/schema";
import type { Tx } from "@/db/queries/workspaces";
import { appliesTo, fieldValueText, normalizeFieldValue, type FieldConfig, type FieldDef, type FieldOption, type FieldType, type FieldValue } from "@/lib/custom-fields";
import { keyBetween } from "@/lib/fractional";
import { MAX_CUSTOM_FIELDS, MAX_CUSTOM_FIELD_OPTIONS } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";

// Custom fields (ADR 017): defined for the workspace, valid in every space or in chosen ones;
// one row per ticket and field in ticket_field_value (no row = empty).

export type FieldErrorCode = "not_found" | "name_taken" | "too_many" | "too_many_options" | "invalid_space" | "invalid_value" | "unknown_option" | "too_long" | "field_not_in_space" | "invalid_person";

export class FieldError extends Error {
  constructor(
    public readonly code: FieldErrorCode,
    public readonly field?: string,
  ) {
    super(field ? `${code}:${field}` : code);
  }
}

export type FieldWithCount = FieldDef & { values: number };

const norm = (name: string) => name.replace(/\s+/g, " ").trim();
const COLORS = Object.values(PALETTE);

function toDef(r: { id: string; name: string; type: FieldType; options: unknown; config: unknown; allSpaces: boolean; sort: string; spaceIds: string[] }): FieldDef {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    options: Array.isArray(r.options) ? (r.options as FieldOption[]) : [],
    config: (r.config ?? {}) as FieldConfig,
    spaceIds: r.allSpaces ? null : r.spaceIds,
    sort: r.sort,
  };
}

function selectFields(executor: Tx | typeof db, workspaceId: string) {
  return executor
    .select({
      id: customField.id,
      name: customField.name,
      type: customField.type,
      options: customField.options,
      config: customField.config,
      allSpaces: customField.allSpaces,
      sort: customField.sort,
      spaceIds: sql<string[]>`coalesce((select array_agg(cs."project_id" order by cs."project_id") from "custom_field_space" cs where cs."field_id" = "custom_field"."id"), '{}')`,
      values: sql<number>`(select count(*) from "ticket_field_value" v where v."field_id" = "custom_field"."id")`.mapWith(Number),
    })
    .from(customField)
    .where(eq(customField.workspaceId, workspaceId))
    .orderBy(asc(customField.sort), asc(customField.name));
}

export async function listFields(workspaceId: string, executor: Tx | typeof db = db): Promise<FieldDef[]> {
  return (await selectFields(executor, workspaceId)).map(toDef);
}

/** Fields with the number of tasks that have a value (settings page). */
export async function listFieldsWithCounts(workspaceId: string): Promise<FieldWithCount[]> {
  return (await selectFields(db, workspaceId)).map((r) => ({ ...toDef(r), values: r.values }));
}

export type SpaceOption = { id: string; name: string; key: string; color: string };

/** All shared spaces of the workspace (archived ones too: their fields keep working) for the field settings; personal lists stay out (ADR 023). */
export async function listSpaceOptions(workspaceId: string): Promise<SpaceOption[]> {
  return db
    .select({ id: project.id, name: project.name, key: project.key, color: project.color })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), isNull(project.ownerUserId)))
    .orderBy(asc(sql`lower(${project.name})`));
}

async function assertSpaces(tx: Tx, workspaceId: string, spaceIds: string[] | null) {
  if (!spaceIds) return;
  if (spaceIds.length === 0) throw new FieldError("invalid_space");
  const found = await tx.select({ id: project.id }).from(project).where(and(eq(project.workspaceId, workspaceId), inArray(project.id, spaceIds), isNull(project.ownerUserId)));
  if (found.length !== new Set(spaceIds).size) throw new FieldError("invalid_space");
}

async function assertFreeName(tx: Tx, workspaceId: string, name: string, exceptId?: string) {
  const [clash] = await tx
    .select({ id: customField.id })
    .from(customField)
    .where(and(eq(customField.workspaceId, workspaceId), eq(sql`lower(${customField.name})`, name.toLowerCase()), exceptId ? sql`${customField.id} <> ${exceptId}` : sql`true`))
    .limit(1);
  if (clash) throw new FieldError("name_taken");
}

/** Option list with ids: kept ids stay, new names get an id and the next palette color; names are unique. */
function cleanOptions(input: Array<{ id?: string; name: string; color?: string }>, previous: FieldOption[]): FieldOption[] {
  const out: FieldOption[] = [];
  const seen = new Set<string>();
  for (const o of input) {
    const name = norm(o.name);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const old = o.id ? previous.find((p) => p.id === o.id) : undefined;
    const color = o.color && /^#[0-9A-Fa-f]{6}$/.test(o.color) ? o.color.toUpperCase() : (old?.color ?? COLORS[(previous.length + out.length) % COLORS.length]!);
    out.push({ id: old?.id ?? randomUUID(), name, color });
  }
  if (out.length > MAX_CUSTOM_FIELD_OPTIONS) throw new FieldError("too_many_options");
  return out;
}

async function setSpaces(tx: Tx, workspaceId: string, fieldId: string, spaceIds: string[] | null) {
  await tx.delete(customFieldSpace).where(eq(customFieldSpace.fieldId, fieldId));
  if (spaceIds?.length) await tx.insert(customFieldSpace).values([...new Set(spaceIds)].map((projectId) => ({ fieldId, projectId, workspaceId })));
}

export type NewField = { name: string; type: FieldType; options?: Array<{ name: string; color?: string }>; config?: FieldConfig; spaceIds: string[] | null };

export async function createField(workspaceId: string, input: NewField, executor?: Tx): Promise<FieldDef> {
  const run = async (tx: Tx) => {
    const name = norm(input.name);
    const [{ count } = { count: 0 }] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(customField).where(eq(customField.workspaceId, workspaceId));
    if (count >= MAX_CUSTOM_FIELDS) throw new FieldError("too_many");
    await assertFreeName(tx, workspaceId, name);
    await assertSpaces(tx, workspaceId, input.spaceIds);
    const options = input.type === "select" || input.type === "multi_select" ? cleanOptions(input.options ?? [], []) : [];
    const [last] = await tx.select({ sort: customField.sort }).from(customField).where(eq(customField.workspaceId, workspaceId)).orderBy(desc(customField.sort)).limit(1);
    const [row] = await tx
      .insert(customField)
      .values({ workspaceId, name, type: input.type, options, config: input.type === "number" ? (input.config ?? {}) : {}, allSpaces: input.spaceIds === null, sort: keyBetween(last?.sort ?? null, null) })
      .returning({ id: customField.id });
    await setSpaces(tx, workspaceId, row!.id, input.spaceIds);
    return (await listFields(workspaceId, tx)).find((f) => f.id === row!.id)!;
  };
  return executor ? run(executor) : db.transaction(run);
}

export type FieldUpdate = { name?: string; options?: Array<{ id?: string; name: string; color?: string }>; config?: FieldConfig; spaceIds?: string[] | null };

/**
 * Rename, change options, unit or spaces. The type stays (values would not fit). A removed option
 * disappears from every task; values in spaces the field leaves stay stored but are not shown.
 */
export async function updateField(workspaceId: string, fieldId: string, input: FieldUpdate): Promise<FieldDef> {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(customField).where(and(eq(customField.id, fieldId), eq(customField.workspaceId, workspaceId))).for("update").limit(1);
    if (!current) throw new FieldError("not_found");
    const set: Partial<typeof customField.$inferInsert> = {};
    if (input.name !== undefined) {
      const name = norm(input.name);
      await assertFreeName(tx, workspaceId, name, fieldId);
      set.name = name;
    }
    if (input.options !== undefined && (current.type === "select" || current.type === "multi_select")) {
      const previous = (current.options as FieldOption[]) ?? [];
      const next = cleanOptions(input.options, previous);
      const removed = previous.filter((p) => !next.some((n) => n.id === p.id)).map((p) => p.id);
      if (removed.length > 0) {
        if (current.type === "select") {
          await tx.delete(ticketFieldValue).where(and(eq(ticketFieldValue.fieldId, fieldId), inArray(sql`${ticketFieldValue.value} #>> '{}'`, removed)));
        } else {
          // Drop the removed ids from every list; a list that ends up empty is deleted.
          const list = sql`array[${sql.join(removed.map((r) => sql`${r}`), sql`, `)}]::text[]`;
          await tx.execute(sql`update "ticket_field_value" set "value" = coalesce((select jsonb_agg(e) from jsonb_array_elements("value") e where not (e #>> '{}' = any(${list}))), '[]'::jsonb) where "field_id" = ${fieldId}`);
          await tx.delete(ticketFieldValue).where(and(eq(ticketFieldValue.fieldId, fieldId), sql`${ticketFieldValue.value} = '[]'::jsonb`));
        }
      }
      // Values follow the option order (normalizeFieldValue keeps lists in that order).
      set.options = next;
    }
    if (input.config !== undefined && current.type === "number") set.config = input.config;
    if (input.spaceIds !== undefined) {
      await assertSpaces(tx, workspaceId, input.spaceIds);
      set.allSpaces = input.spaceIds === null;
      await setSpaces(tx, workspaceId, fieldId, input.spaceIds);
    }
    if (Object.keys(set).length > 0) await tx.update(customField).set(set).where(eq(customField.id, fieldId));
    return (await listFields(workspaceId, tx)).find((f) => f.id === fieldId)!;
  });
}

/** Deletes the field and every value of it. */
export async function deleteField(workspaceId: string, fieldId: string): Promise<void> {
  const rows = await db.delete(customField).where(and(eq(customField.id, fieldId), eq(customField.workspaceId, workspaceId))).returning({ id: customField.id });
  if (rows.length === 0) throw new FieldError("not_found");
}

async function activeMembers(tx: Tx, workspaceId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({ id: membership.userId, name: user.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.status, "active"), inArray(membership.userId, ids)));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * Sets custom field values of one ticket inside the caller's transaction: `values` maps field id →
 * new value (null clears). Every field must apply to the ticket's space; each real change is logged.
 * Returns whether anything changed.
 */
export async function setTicketFieldValues(
  tx: Tx,
  actor: { userId: string; workspaceId: string; via?: "web" | "mcp" | "api" },
  target: { id: string; projectId: string },
  values: Record<string, unknown>,
): Promise<Array<{ field: string; to: string | null }>> {
  const ids = Object.keys(values);
  if (ids.length === 0) return [];
  const fields = (await listFields(actor.workspaceId, tx)).filter((f) => ids.includes(f.id));
  const current = await tx
    .select({ fieldId: ticketFieldValue.fieldId, value: ticketFieldValue.value })
    .from(ticketFieldValue)
    .where(and(eq(ticketFieldValue.ticketId, target.id), inArray(ticketFieldValue.fieldId, ids)));
  const changed: Array<{ field: string; to: string | null }> = [];
  for (const id of ids) {
    const field = fields.find((f) => f.id === id);
    if (!field) throw new FieldError("not_found", id);
    if (!appliesTo(field, target.projectId)) throw new FieldError("field_not_in_space", field.name);
    const result = normalizeFieldValue(field, values[id]);
    if ("problem" in result) throw new FieldError(result.problem, field.name);
    const next = result.value;
    let names = new Map<string, string>();
    if (field.type === "people" && Array.isArray(next)) {
      names = await activeMembers(tx, actor.workspaceId, next);
      if (names.size !== next.length) throw new FieldError("invalid_person", field.name);
    }
    const before = current.find((c) => c.fieldId === id)?.value as FieldValue | undefined;
    if (JSON.stringify(before ?? null) === JSON.stringify(next)) continue;
    if (next === null) {
      await tx.delete(ticketFieldValue).where(and(eq(ticketFieldValue.ticketId, target.id), eq(ticketFieldValue.fieldId, id)));
    } else {
      await tx
        .insert(ticketFieldValue)
        .values({ ticketId: target.id, fieldId: id, workspaceId: actor.workspaceId, value: next })
        .onConflictDoUpdate({ target: [ticketFieldValue.ticketId, ticketFieldValue.fieldId], set: { value: next, updatedAt: new Date() } });
    }
    const to = next === null ? null : fieldValueText(field, next, (u) => names.get(u) ?? "?");
    await tx.insert(activity).values({
      workspaceId: actor.workspaceId,
      ticketId: target.id,
      actorId: actor.userId,
      type: "field",
      payload: { field: field.name, type: field.type, to },
      via: actor.via ?? "web",
    });
    changed.push({ field: field.name, to });
  }
  if (changed.length) await tx.update(ticket).set({ updatedAt: new Date() }).where(eq(ticket.id, target.id));
  return changed;
}

/**
 * Field values given by names, as people and tools write them (MCP, the ClickUp-compatible API):
 * field by name or id (case-insensitive), options by name or id, people via `person` (e-mail,
 * name, "me"). Returns field id → raw value for setTicketFieldValues.
 */
export async function fieldValuesByName(
  workspaceId: string,
  projectId: string,
  input: Record<string, unknown>,
  person: (who: string) => Promise<string>,
): Promise<Record<string, unknown>> {
  const fields = await listFields(workspaceId);
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(input)) {
    const field = fields.find((f) => f.id === key) ?? fields.find((f) => f.name.toLowerCase() === key.trim().toLowerCase());
    if (!field) throw new FieldError("not_found", key);
    if (!appliesTo(field, projectId)) throw new FieldError("field_not_in_space", field.name);
    if (raw === null || raw === undefined) {
      out[field.id] = null;
      continue;
    }
    const option = (v: unknown) => {
      const s = String(v).trim();
      const o = field.options.find((x) => x.id === s) ?? field.options.find((x) => x.name.toLowerCase() === s.toLowerCase());
      if (!o) throw new FieldError("unknown_option", `${field.name}: ${s}`);
      return o.id;
    };
    const list = (v: unknown) => (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim()).filter(Boolean);
    if (field.type === "select") out[field.id] = raw === "" ? null : option(raw);
    else if (field.type === "multi_select") out[field.id] = list(raw).map(option);
    else if (field.type === "people") out[field.id] = await Promise.all(list(raw).map(person));
    else if (field.type === "checkbox") out[field.id] = typeof raw === "string" ? ["ja", "yes", "true", "1", "x", "✓"].includes(raw.trim().toLowerCase()) : Boolean(raw);
    else out[field.id] = raw;
  }
  return out;
}

/** The ticket's filled fields of its space as name/text pairs (MCP, export). */
export async function ticketFieldTexts(workspaceId: string, ticketId: string, projectId: string): Promise<Array<{ name: string; value: string }>> {
  const [fields, values] = await Promise.all([
    listFields(workspaceId),
    db.select({ fieldId: ticketFieldValue.fieldId, value: ticketFieldValue.value }).from(ticketFieldValue).where(and(eq(ticketFieldValue.ticketId, ticketId), eq(ticketFieldValue.workspaceId, workspaceId))),
  ]);
  const people = [...new Set(values.flatMap((v) => (Array.isArray(v.value) ? (v.value as string[]) : [])))];
  const names = people.length ? new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people))).map((u) => [u.id, u.name])) : new Map<string, string>();
  return fields
    .filter((f) => appliesTo(f, projectId))
    .flatMap((f) => {
      const v = values.find((x) => x.fieldId === f.id)?.value as FieldValue | undefined;
      const text = fieldValueText(f, v, (id) => names.get(id) ?? "?");
      return text ? [{ name: f.name, value: text }] : [];
    });
}
