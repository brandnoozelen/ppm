// Columns of ClickUp's list views → our view columns (feedback 2026-12-01). Server side of
// src/lib/view-columns.ts (the sync reads them, the browser never needs this part).

import { clampColumnWidth } from "@/lib/list-layout";
import type { DataColumn, ViewColumns } from "@/lib/view-columns";

/** ClickUp's built-in column names → ours; everything else (time tracked, tags …) has no column here. */
const CLICKUP_BUILT_IN: Record<string, DataColumn> = {
  status: "status",
  assignee: "assignee",
  assignees: "assignee",
  creator: "responsible",
  createdBy: "responsible",
  dueDate: "due",
  due_date: "due",
  priority: "priority",
  commentCount: "comments",
  comments: "comments",
};

type RawColumn = { field?: unknown; hidden?: unknown; width?: unknown; idx?: unknown };

/**
 * The view a list or space opens with in ClickUp: the required list view, else the first list view.
 * `res` is the answer of GET /list/{id}/view or /space/{id}/view.
 */
export function pickListView(res: unknown): { columns: RawColumn[] } | null {
  const r = (res && typeof res === "object" ? res : {}) as { views?: unknown; required_views?: { list?: unknown } };
  const isList = (v: unknown): v is { type: string; columns?: { fields?: unknown } } => Boolean(v) && typeof v === "object" && (v as { type?: unknown }).type === "list";
  const views = Array.isArray(r.views) ? r.views : [];
  const view = [r.required_views?.list, ...views].find(isList);
  if (!view) return null;
  const fields = view.columns?.fields;
  return { columns: Array.isArray(fields) ? (fields as RawColumn[]) : [] };
}

/**
 * ClickUp columns → our column ids in ClickUp's order, with widths. Custom fields ("cf_<id>") go
 * through `fieldIdOf` (same-named ClickUp fields share one field here); hidden and unknown ones drop.
 */
export function fromClickUpColumns(raw: RawColumn[], fieldIdOf: (clickUpFieldId: string) => string | undefined): Omit<ViewColumns, "at"> {
  const columns: string[] = [];
  const widths: Record<string, number> = {};
  const sorted = [...raw].sort((a, b) => (Number(a.idx) || 0) - (Number(b.idx) || 0));
  for (const c of sorted) {
    if (c.hidden === true || typeof c.field !== "string") continue;
    const id = c.field.startsWith("cf_") ? fieldIdOf(c.field.slice(3)) : CLICKUP_BUILT_IN[c.field];
    if (!id || columns.includes(id)) continue;
    columns.push(id);
    if (typeof c.width === "number" && Number.isFinite(c.width) && c.width > 0) widths[id] = clampColumnWidth(c.width);
  }
  return { columns, widths };
}

