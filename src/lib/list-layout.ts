// Column layout of the list per person and workspace (feedback 2026-11-27, Sprint 11c), stored in
// user_pref.list_layout: order and width of the data columns (fixed ones and custom fields, by id) and
// the custom field columns shown per space. Plain and client-safe.

export type ListLayout = {
  /** Column ids in the order the person arranged them (status, assignee, …, field ids). */
  order: string[];
  /** Width in px per column id. */
  widths: Record<string, number>;
  /** Shown custom field columns per space (project id → field ids); before views existed. */
  fields: Record<string, string[]>;
  /**
   * The person's own columns per view (list or space id → column ids in order, built-in and fields),
   * saved once they change a column there (feedback 2026-12-01). Wins over the view's ClickUp columns.
   */
  views: Record<string, string[]>;
  /** Field columns whose "Berechnen" under each group is switched on (sum for numbers, else filled count). */
  calcs: string[];
};

export const EMPTY_LIST_LAYOUT: ListLayout = { order: [], widths: {}, fields: {}, views: {}, calcs: [] };
export const COLUMN_MIN = 64;
export const COLUMN_MAX = 640;
export const COLUMN_STEP = 16;
export const MAX_LAYOUT_COLUMNS = 400;
export const MAX_LAYOUT_SPACES = 1000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const clampColumnWidth = (px: number) => Math.round(Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, px)));

/** Keeps only well-formed entries (the stored value is JSON; old or hand-edited rows stay harmless). */
export function cleanListLayout(value: unknown): ListLayout {
  const v = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof ListLayout, unknown>>;
  const ids = (a: unknown) => (Array.isArray(a) ? [...new Set(a.filter((x): x is string => typeof x === "string" && ID.test(x)))] : []);
  const order = ids(v.order).slice(0, MAX_LAYOUT_COLUMNS);
  const widths: Record<string, number> = {};
  if (v.widths && typeof v.widths === "object") {
    for (const [k, w] of Object.entries(v.widths).slice(0, MAX_LAYOUT_COLUMNS)) if (ID.test(k) && typeof w === "number" && Number.isFinite(w)) widths[k] = clampColumnWidth(w);
  }
  const fields: Record<string, string[]> = {};
  if (v.fields && typeof v.fields === "object") {
    for (const [k, list] of Object.entries(v.fields).slice(0, MAX_LAYOUT_SPACES)) if (ID.test(k)) fields[k] = ids(list).slice(0, MAX_LAYOUT_COLUMNS);
  }
  const views: Record<string, string[]> = {};
  if (v.views && typeof v.views === "object") {
    for (const [k, list] of Object.entries(v.views).slice(0, MAX_LAYOUT_SPACES)) if (ID.test(k)) views[k] = ids(list).slice(0, MAX_LAYOUT_COLUMNS);
  }
  return { order, widths, fields, views, calcs: ids(v.calcs).slice(0, MAX_LAYOUT_COLUMNS) };
}

/** `ids` (in their default order) arranged by the saved order; ids it does not know keep their default place after the known ones. */
export function orderColumns(ids: readonly string[], order: readonly string[]): string[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return ids
    .map((id, i) => ({ id, i, r: rank.get(id) }))
    .sort((a, b) => (a.r ?? Infinity) - (b.r ?? Infinity) || a.i - b.i)
    .map((x) => x.id);
}

/**
 * New saved order after moving `id` to `index` among the visible columns `visible` (already ordered).
 * Columns the person cannot see now keep their saved place relative to the others.
 */
export function moveColumn(visible: readonly string[], order: readonly string[], id: string, index: number): string[] {
  const from = visible.indexOf(id);
  if (from < 0) return [...order];
  const next = visible.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(index, next.length)), 0, id);
  return [...next, ...order.filter((x) => !next.includes(x))];
}
