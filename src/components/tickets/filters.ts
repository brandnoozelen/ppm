import { isTicketType, type TicketType } from "@/lib/ticket-hierarchy";
import { dueBucket, type DueBucket } from "./list-model";

// Filters live in the URL (shareable, saved views store the query string). Pure + unit-tested.

export type Filters = {
  assignee?: string; // "me" | "none" | userId
  priority?: number; // exact 0–4
  due?: Exclude<DueBucket, "later"> | "later";
  /** Label ids; a ticket matches when it carries any of them. URL: label=a,b */
  labels?: string[];
  type?: TicketType;
  q?: string;
  /**
   * Custom fields (ADR 017): field id → wanted option ids ("1" = ticked checkbox). Same field: any
   * of them; different fields: all. URL: cf=<field>.<option>,<field>.<option>
   */
  fields?: Record<string, string[]>;
};

export const FILTER_KEYS = ["assignee", "priority", "due", "label", "type", "q", "cf"] as const;

export function readFilters(params: URLSearchParams): Filters {
  const f: Filters = {};
  const a = params.get("assignee");
  if (a) f.assignee = a;
  const p = params.get("priority");
  if (p !== null && /^[0-4]$/.test(p)) f.priority = Number(p);
  const d = params.get("due");
  if (d && ["overdue", "today", "week", "later", "none"].includes(d)) f.due = d as Filters["due"];
  const l = [...new Set((params.get("label") ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 20);
  if (l.length) f.labels = l;
  const type = params.get("type");
  if (isTicketType(type)) f.type = type;
  const q = params.get("q")?.trim();
  if (q) f.q = q.slice(0, 200);
  const cf: Record<string, string[]> = {};
  for (const pair of (params.get("cf") ?? "").split(",").slice(0, 50)) {
    const [field, option] = pair.split(".");
    if (field && option && /^[\w-]{1,64}$/.test(field) && /^[\w-]{1,64}$/.test(option) && !cf[field]?.includes(option)) cf[field] = [...(cf[field] ?? []), option];
  }
  if (Object.keys(cf).length) f.fields = cf;
  return f;
}

export const hasFilters = (f: Filters) => Object.keys(f).length > 0;

type Filterable = { type?: TicketType; title: string; description?: string | null; assigneeId: string | null; extraAssigneeIds?: string[]; priority: number; dueDate: string | null; statusId: string; labelIds: string[]; number: number; fields?: Record<string, unknown> };

export function applyFilters<T extends Filterable>(tickets: readonly T[], f: Filters, ctx: { currentUserId: string; today: string; doneStatusIds: Set<string>; projectKey: string }): T[] {
  const words = f.q ? f.q.toLowerCase().split(/\s+/).filter(Boolean) : [];
  return tickets.filter((t) => {
    // A person filter matches the main assignee and the further people (ADR 009).
    const people = t.extraAssigneeIds ?? [];
    if (f.assignee === "none" && (t.assigneeId || people.length > 0)) return false;
    if (f.assignee && f.assignee !== "none") {
      const who = f.assignee === "me" ? ctx.currentUserId : f.assignee;
      if (t.assigneeId !== who && !people.includes(who)) return false;
    }
    if (f.priority !== undefined && t.priority !== f.priority) return false;
    if (f.due && dueBucket(t.dueDate, ctx.today, ctx.doneStatusIds.has(t.statusId)) !== f.due) return false;
    if (f.labels && !f.labels.some((id) => t.labelIds.includes(id))) return false;
    if (f.type && (t.type ?? "task") !== f.type) return false;
    for (const [field, wanted] of Object.entries(f.fields ?? {})) {
      const v = t.fields?.[field];
      const have = v === true ? ["1"] : Array.isArray(v) ? (v as string[]) : typeof v === "string" ? [v] : [];
      if (!wanted.some((o) => have.includes(o))) return false;
    }
    if (words.length) {
      const hay = `${ctx.projectKey}-${t.number} ${t.title} ${t.description ?? ""}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

/** The cf= value for a set of field filters (empty → null, which removes the parameter). */
export function fieldFilterParam(fields: Record<string, string[]>): string | null {
  const pairs = Object.entries(fields).flatMap(([field, options]) => options.map((o) => `${field}.${o}`));
  return pairs.length ? pairs.join(",") : null;
}
