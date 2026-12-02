// Readable text of a change: task activity (ticket detail, change log) and structural changes
// (change log, ADR 019). Pure – used on the client (task detail) and the server (log page, CSV).
import type { Messages } from "./i18n/de";
import { intlLocale, type Locale } from "./i18n/locale";
import { isTicketType } from "./ticket-hierarchy";

/** What one task activity entry says, e.g. "hat den Status von Offen auf Erledigt gesetzt". */
export function describeTaskActivity(a: { type: string; payload: unknown }, t: Pick<Messages, "activity" | "priority" | "hierarchy">, locale: Locale): string {
  const p = a.payload as Record<string, unknown>;
  const str = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : String(v));
  switch (a.type) {
    case "created": return p.template ? t.activity.fromTemplate(str(p.template)) : t.activity.created;
    case "deleted": return t.activity.deleted;
    case "title": return t.activity.title(str(p.to));
    case "description": return t.activity.description;
    case "status": return t.activity.status(str(p.from), str(p.to));
    case "priority": return t.activity.priority(t.priority[(["none", "low", "medium", "high", "urgent"] as const)[Number(p.to)] ?? "none"]);
    case "assignee": return p.to ? t.activity.assignee(str(p.to)) : t.activity.unassigned;
    case "timing": return p.to ? t.activity.timing(str(p.to)) : t.activity.timingRemoved;
    case "due":
      if (p.to && p.timing) return t.activity.dueByTiming(new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC" }).format(new Date(`${String(p.to)}T00:00:00Z`)), str(p.timing));
      return p.to ? t.activity.due(new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC" }).format(new Date(`${String(p.to)}T00:00:00Z`))) : t.activity.dueRemoved;
    case "start": return p.to ? t.activity.start(new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC" }).format(new Date(`${String(p.to)}T00:00:00Z`))) : t.activity.startRemoved;
    case "field": {
      const to = p.to === null || p.to === undefined ? null : p.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(p.to)) ? new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC" }).format(new Date(`${String(p.to)}T00:00:00Z`)) : String(p.to);
      return to === null ? t.activity.fieldCleared(str(p.field)) : t.activity.field(str(p.field), to);
    }
    case "list": return p.to ? t.activity.list(str(p.to)) : t.activity.listRemoved;
    case "assignees": return t.activity.assignees((p.added as string[]) ?? [], (p.removed as string[]) ?? []);
    case "responsibles": return t.activity.responsibles((p.added as string[]) ?? [], (p.removed as string[]) ?? []);
    case "groups": return t.activity.groups((p.added as string[]) ?? [], (p.removed as string[]) ?? []);
    case "merged": return t.activity.merged(((p.from as string[]) ?? []).join(", "));
    case "lists": return t.activity.lists((p.added as string[]) ?? [], (p.removed as string[]) ?? []);
    case "labels": return t.activity.labels((p.added as string[]) ?? [], (p.removed as string[]) ?? []);
    case "subtask_added": return t.activity.subtask_added(str(p.title));
    case "subtask_done": return t.activity.subtask_done(str(p.title));
    case "subtask_reopened": return t.activity.subtask_reopened(str(p.title));
    case "subtask_removed": return t.activity.subtask_removed(str(p.title));
    case "attachment_added": return t.activity.attachment_added(str(p.fileName));
    case "attachment_removed": return t.activity.attachment_removed(str(p.fileName));
    case "imported": return t.activity.imported(str(p.source), p.ref ? String(p.ref) : "");
    case "type": return t.activity.type(isTicketType(p.from) ? t.hierarchy.types[p.from] : str(p.from), isTicketType(p.to) ? t.hierarchy.types[p.to] : str(p.to));
    case "parent": return p.to ? t.activity.parent(str(p.to)) : t.activity.parentRemoved;
    case "due_time": return p.to ? t.activity.dueTime(str(p.to)) : t.activity.dueTimeRemoved;
    case "space": return t.activity.space(str(p.from), str(p.to));
    case "checklist_converted": return t.activity.checklist_converted(str(p.title), str(p.key));
    default: return a.type;
  }
}

type ChangeMessages = Pick<Messages, "activity" | "priority" | "hierarchy" | "changes" | "roles">;

const str = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : String(v));

/** Attribute changes "Name: A → B; Farbe: … " of an "updated" entry. */
function changeList(p: Record<string, unknown>, t: ChangeMessages): string {
  const changes = (p.changes ?? {}) as Record<string, { from: unknown; to: unknown }>;
  const parts = Object.entries(changes).map(([k, v]) => `${(t.changes.attrs as Record<string, string>)[k] ?? k}: ${str(v.from)} → ${str(v.to)}`);
  if (p.name && typeof p.name === "object") {
    const n = p.name as { from: unknown; to: unknown };
    parts.push(`${t.changes.attrs.name}: ${str(n.from)} → ${str(n.to)}`);
  }
  if (Array.isArray(p.optionsAdded)) parts.push(t.changes.optionsAdded(p.optionsAdded.join(", ")));
  if (Array.isArray(p.optionsRemoved)) parts.push(t.changes.optionsRemoved(p.optionsRemoved.join(", ")));
  if (p.spaces) parts.push(t.changes.spacesChanged);
  if (p.config) parts.push(t.changes.configChanged);
  if (p.movedTo) parts.push(t.changes.statusDeleted(str(p.movedTo)));
  return parts.join("; ");
}

/** What one change-log entry says (without person and time). */
export function describeChange(row: { entity: string; type: string; payload: unknown }, t: ChangeMessages, locale: Locale): string {
  const p = (row.payload ?? {}) as Record<string, unknown>;
  const role = (r: unknown) => (r === "owner" || r === "admin" || r === "member" ? t.roles[r] : str(r));
  const withDetails = (head: string) => {
    const details = changeList(p, t);
    return details ? `${head}: ${details}` : head;
  };
  switch (row.entity) {
    case "task":
      return describeTaskActivity(row, t, locale);
    case "integration":
      return (t.changes.integration as Record<string, string>)[row.type] ?? row.type;
    case "member":
      if (row.type === "invited") return t.changes.member.invited(role(p.role));
      if (row.type === "role") return t.changes.member.role(role(p.from), role(p.to));
      if (row.type === "removed") return t.changes.member.removed;
      return row.type;
    case "space":
      if (row.type === "moved") return t.changes.space.moved(str(p.from), str(p.to));
      if (row.type === "updated") return withDetails(t.changes.space.updated);
      if (row.type === "created" || row.type === "archived" || row.type === "restored") return t.changes.space[row.type];
      return row.type;
    default:
      if (row.type === "renamed") return t.changes.generic.renamed(str(p.from), str(p.to));
      if (row.type === "updated") return withDetails(t.changes.generic.updated);
      if (row.type === "deleted") return withDetails(t.changes.generic.deleted);
      if (row.type === "created") return p.template ? t.changes.generic.fromTemplate(str(p.template)) : t.changes.generic.created;
      if (row.type === "template" || row.type === "untemplate") return t.changes.generic[row.type];
      if (row.type === "moved") return t.changes.generic.movedList(p.from ? str(p.from) : t.changes.generic.spaceRoot, p.to ? str(p.to) : t.changes.generic.spaceRoot);
      return row.type;
  }
}
