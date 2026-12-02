// Columns of the list view that a person can switch off (docs/ONBOARDING.md §4). Plain, client-safe;
// stored per person and workspace in user_pref.hidden_columns.
export const LIST_COLUMNS = ["key", "status", "priority", "assignee", "responsible", "due", "comments"] as const;
export type ListColumn = (typeof LIST_COLUMNS)[number];
/** The task ID column is off until a person switches it on (feedback 2026-11-27). */
export const DEFAULT_HIDDEN_COLUMNS: ListColumn[] = ["key"];

export function cleanHiddenColumns(value: readonly string[]): ListColumn[] {
  return LIST_COLUMNS.filter((c) => value.includes(c));
}
