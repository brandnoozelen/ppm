// Columns of a view (feedback 2026-12-01): a list or a whole space shows the columns of its ClickUp
// list view – the same set, order and widths for everyone. A person who changes a column there gets
// their own set for that view (user_pref.list_layout.views). Without both, the older per-person
// settings apply (hidden built-in columns, field columns per space, one order for all).
// Plain and client-safe.

import { orderColumns, type ListLayout } from "@/lib/list-layout";

/** Built-in data columns after the title (the task ID column stays a separate switch). */
export const DATA_COLUMNS = ["status", "assignee", "responsible", "due", "priority", "comments"] as const;
export type DataColumn = (typeof DATA_COLUMNS)[number];

/** Stored on task_list / project (`view_columns`): what the ClickUp list view shows, and when it was read. */
export type ViewColumns = { columns: string[]; widths: Record<string, number>; at: string };

export type ResolvedColumns = {
  /** Visible column ids after the title, in order (built-in and field ids). */
  columns: string[];
  widths: Record<string, number>;
};

/**
 * What a view shows: the person's own set for it, else the ClickUp view's, else the older settings.
 * Ids that no longer exist (deleted fields) are left out.
 */
export function resolveColumns(input: { viewKey: string; viewDefault: Pick<ViewColumns, "columns" | "widths"> | null; layout: ListLayout; hidden: readonly string[]; legacyFields: readonly string[]; fieldIds: readonly string[] }): ResolvedColumns {
  const { viewKey, viewDefault, layout, hidden, legacyFields, fieldIds } = input;
  const known = (id: string) => (DATA_COLUMNS as readonly string[]).includes(id) || fieldIds.includes(id);
  const widths = { ...(viewDefault?.widths ?? {}), ...layout.widths };
  const own = layout.views[viewKey];
  if (own) return { columns: own.filter(known), widths };
  if (viewDefault) return { columns: viewDefault.columns.filter(known), widths };
  // The status shows as the icon before the title; its column comes only when a view asks for it.
  const base = [...DATA_COLUMNS.filter((c) => c !== "status" && !hidden.includes(c)), ...legacyFields.filter((id) => fieldIds.includes(id))];
  return { columns: orderColumns(base, layout.order), widths };
}

/** A column switched on or off in a view: on goes to the end, off drops out; the rest keeps its order. */
export function toggleColumn(columns: readonly string[], id: string, on: boolean): string[] {
  return on ? (columns.includes(id) ? [...columns] : [...columns, id]) : columns.filter((c) => c !== id);
}
