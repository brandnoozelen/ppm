// Value mappings from an external tool onto inhouseticket: status suggestions, people by e-mail,
// and the ticket fields of one task. Pure (no database, no framework) – the setup wizard shows the
// suggestions, the engine applies the confirmed mapping.

import { MAX_DESCRIPTION, MAX_EXTRA_ASSIGNEES, MAX_LABEL_NAME, MAX_SUBTASKS, MAX_TITLE } from "../limits";
import { guessCategory, mapCategoryWord, type Category } from "../import/source";
import { targetStatus, type DefaultStatusName } from "../import/plan";
import type { ExternalField, ExternalPerson, ExternalStatus, ExternalTask } from "./types";

/** Local side of a status mapping: one of the default statuses, or "own" (own status per project). */
export const STATUS_TARGETS = ["Offen", "In Arbeit", "Review", "Erledigt", "own"] as const;
export type StatusTarget = (typeof STATUS_TARGETS)[number];
export const isStatusTarget = (v: unknown): v is StatusTarget => typeof v === "string" && (STATUS_TARGETS as readonly string[]).includes(v);

export type StatusSuggestion = { target: StatusTarget; category: Category };

// Words the concept names explicitly (done/complete/closed/abgeschlossen, in progress/in
// bearbeitung, to do/open/neu/not started) plus the category words the CSV import already knows.
// Archived/closed variants seen in a real export: closed "archiv", Closed, archived, achived (sic).
const SURE_DONE = /^(done|complete|completed|abgeschlossen|erledigt|fertig|achived)$|^(closed|archiv)/;
const SURE_ACTIVE = /^(in progress|in bearbeitung|in arbeit|doing)$/;
const SURE_OPEN = /^(to do|todo|open|neu|new|not started|offen|backlog)$/;

/**
 * Suggestion for one external status. ClickUp's status type decides where it is unambiguous
 * ("open" = first column, "closed"/"done" = finished); custom statuses map by name when the name
 * is clear, otherwise they become an own status (category guessed from the name).
 */
export function suggestStatus(status: Pick<ExternalStatus, "name" | "type">): StatusSuggestion {
  const name = status.name.trim().toLowerCase();
  const type = status.type.trim().toLowerCase();
  if (type === "closed" || type === "done" || SURE_DONE.test(name)) return { target: "Erledigt", category: "done" };
  if (type === "open" || SURE_OPEN.test(name)) return { target: "Offen", category: "open" };
  if (SURE_ACTIVE.test(name)) return { target: "In Arbeit", category: "active" };
  const word = mapCategoryWord(name);
  if (word) return { target: targetStatus(name, word), category: word };
  return { target: "own", category: guessCategory(name) };
}

/** Category of a mapped status (for "own": the suggested one). */
export function targetCategory(target: StatusTarget, ownCategory: Category): Category {
  if (target === "own") return ownCategory;
  return target === "Erledigt" ? "done" : target === "Offen" ? "open" : "active";
}

export const DEFAULT_STATUS_TARGETS: readonly DefaultStatusName[] = ["Offen", "In Arbeit", "Review", "Erledigt"];

export type LocalMember = { id: string; email: string; name: string };

/** People matched by e-mail (case-insensitive). Unmatched → null (ticket stays unassigned). */
export function matchPeople(people: ExternalPerson[], members: LocalMember[]): Map<string, string | null> {
  const byEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.id]));
  return new Map(people.map((p) => [p.id, p.email ? (byEmail.get(p.email.toLowerCase()) ?? null) : null]));
}

/**
 * People known only by name (ClickUp CSV export): exact name, case-insensitive and trimmed. A name
 * two members share matches nobody – a wrong assignee is worse than none.
 */
export function matchByName(members: Array<Pick<LocalMember, "id" | "name">>): (name: string) => string | null {
  const norm = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();
  const byName = new Map<string, string | null>();
  for (const m of members) {
    const key = norm(m.name);
    if (!key) continue;
    byName.set(key, byName.has(key) ? null : m.id);
  }
  return (name) => byName.get(norm(name)) ?? null;
}

/**
 * Person by name with a confirmed choice first (CSV import: field_mapping kind "user", external
 * value = the name; "" = nobody). Keys of `saved` are lower-case names. A choice pointing at someone
 * who is no longer a member falls back to the name match.
 */
export function nameResolver(members: Array<Pick<LocalMember, "id" | "name">>, saved: Map<string, string | null>): (name: string) => string | null {
  const byName = matchByName(members);
  const ids = new Set(members.map((m) => m.id));
  return (name) => {
    const key = name.replace(/\s+/g, " ").trim().toLowerCase();
    if (saved.has(key)) {
      const id = saved.get(key) ?? null;
      if (id === null || ids.has(id)) return id;
    }
    return byName(name);
  };
}

export const MILESTONE_LABEL = "Meilenstein";

/**
 * Labels of a task: tags and "Meilenstein". Unique, ≤ 50 chars. Folder and list are real folders
 * and lists inside the space since ADR 018 (before, they were labels).
 */
export function taskLabels(task: ExternalTask): string[] {
  const out: string[] = [];
  const add = (raw: string | null) => {
    const name = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_NAME).trim();
    if (name && !out.some((l) => l.toLowerCase() === name.toLowerCase())) out.push(name);
  };
  task.tags.forEach(add);
  if (task.milestone) add(MILESTONE_LABEL);
  return out;
}

function cut(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

export type ChecklistItem = { title: string; done: boolean };

export type TicketFields = {
  title: string;
  /** Description with the checklist items beyond MAX_SUBTASKS folded in (new tickets). */
  description: string | null;
  priority: number;
  /** YYYY-MM-DD in Europe/Berlin (tickets store a due day, not an instant). */
  dueDate: string | null;
  /** Start day like dueDate; dropped when it lies after the due day (not allowed locally). */
  startDate: string | null;
  /** First checklist items (≤ MAX_SUBTASKS) for the checklist table of a new ticket. */
  checklist: ChecklistItem[];
  /** All checklist items of the source, in order (updates merge them with the local ones). */
  items: ChecklistItem[];
};

/**
 * The description of a task with checklist items that do not fit the checklist as a Markdown list
 * below it, so nothing is lost; cut to MAX_DESCRIPTION.
 */
export function foldChecklist(description: string, overflow: ChecklistItem[], sourceName: string): string | null {
  let text = description.trim();
  if (overflow.length) {
    const list = overflow.map((s) => `- [${s.done ? "x" : " "}] ${s.title}`).join("\n");
    text = `${text}${text ? "\n\n" : ""}**Weitere Checklisten-Punkte (aus ${sourceName}):**\n${list}`;
  }
  return text ? cut(text, MAX_DESCRIPTION) : null;
}

/**
 * Title, description, priority and due date of a task within the limits. Checklist items beyond
 * MAX_SUBTASKS go into the description as a Markdown checklist, so nothing is lost.
 */
export function ticketFields(task: ExternalTask, sourceName: string): TicketFields | null {
  const title = cut(task.title.replace(/\s+/g, " ").trim(), MAX_TITLE);
  if (!title) return null;
  const items = task.checklists.flatMap((c) => c.items).map((i) => ({ title: cut(i.name.replace(/\s+/g, " ").trim(), MAX_TITLE), done: i.done })).filter((i) => i.title);
  const dueDate = task.dueAt ? berlinDay(task.dueAt) : null;
  const startDate = task.startAt ? berlinDay(task.startAt) : null;
  return {
    title,
    description: foldChecklist(task.description, items.slice(MAX_SUBTASKS), sourceName),
    priority: task.priority,
    dueDate,
    startDate: startDate && (!dueDate || startDate <= dueDate) ? startDate : null,
    checklist: items.slice(0, MAX_SUBTASKS),
    items,
  };
}

const itemKey = (title: string) => title.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Checklist of an updated task: source items missing here are appended while there is room, items
 * with the same text take the source's done state, items added by hand stay. What does not fit
 * comes back as `overflow` (for foldChecklist). Before 2026-12-02 only 5 items fit; the rest of
 * older imports arrives this way.
 */
export function mergeChecklist(local: Array<{ id: string; title: string; done: boolean }>, source: ChecklistItem[], max: number): { add: ChecklistItem[]; setDone: Array<{ id: string; done: boolean }>; overflow: ChecklistItem[] } {
  const byKey = new Map(local.map((l) => [itemKey(l.title), l]));
  const add: ChecklistItem[] = [];
  const setDone: Array<{ id: string; done: boolean }> = [];
  const overflow: ChecklistItem[] = [];
  const seen = new Set<string>();
  let room = Math.max(0, max - local.length);
  for (const item of source) {
    const key = itemKey(item.title);
    if (seen.has(key)) continue;
    seen.add(key);
    const mine = byKey.get(key);
    if (mine) {
      if (mine.done !== item.done) setDone.push({ id: mine.id, done: item.done });
    } else if (room > 0) {
      add.push(item);
      room--;
    } else overflow.push(item);
  }
  return { add, setDone, overflow };
}

/** ClickUp people field that means "Verantwortlich" (ADR 024): goes to the responsible people, not into a custom field. */
export function isResponsibleField(field: Pick<ExternalField, "name" | "type">): boolean {
  return field.type === "users" && /^(verantwortlich|responsible)/i.test(field.name.trim());
}

const BERLIN_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

/** Calendar day of an instant in Berlin, "YYYY-MM-DD". */
export function berlinDay(date: Date): string {
  return BERLIN_DAY.format(date);
}

/**
 * Main assignee and further people of a task: the first matched person leads, the others follow in
 * source order (unique, without the main assignee, at most MAX_EXTRA_ASSIGNEES). People without a
 * local member are dropped.
 */
export function taskPeople(localIds: Array<string | null>): { assigneeId: string | null; extraAssigneeIds: string[] } {
  const ids = [...new Set(localIds.filter((id): id is string => Boolean(id)))];
  return { assigneeId: ids[0] ?? null, extraAssigneeIds: ids.slice(1, 1 + MAX_EXTRA_ASSIGNEES) };
}

export type HierarchyRef = { externalId: string; externalParentId: string | null; localId: string; projectId: string };

/**
 * Where a synced ticket belongs: inhouseticket has one subtask level under a story/task, ClickUp
 * nests up to seven. Every task hangs under its top-most synced ancestor ("root"), like the CSV
 * import folds subtasks of subtasks. No parent when the root is the task itself, the parent was
 * not synced (list not selected), the root sits in another project (other space) or the chain
 * loops (broken source data).
 * Returns local ticket id → desired parent ticket id (null = top level).
 */
export function desiredParents(refs: HierarchyRef[]): Map<string, string | null> {
  const byExternal = new Map(refs.map((r) => [r.externalId, r]));
  const out = new Map<string, string | null>();
  for (const r of refs) {
    let root = r;
    let cycle = false;
    const seen = new Set([r.externalId]);
    for (let up = r.externalParentId ? byExternal.get(r.externalParentId) : undefined; up; up = up.externalParentId ? byExternal.get(up.externalParentId) : undefined) {
      if (seen.has(up.externalId)) {
        cycle = true;
        break;
      }
      seen.add(up.externalId);
      root = up;
    }
    out.set(r.localId, !cycle && root !== r && root.projectId === r.projectId ? root.localId : null);
  }
  return out;
}
