// Sorting by a custom field (ADR 017). Own module so the space page does not load all of
// custom-fields.ts up front (JS budget, CLAUDE.md rule 4).
import type { FieldDef, FieldValue } from "./custom-fields";

/** Sort order of two values of the same field; empty values always go last. */
export function compareFieldValues(field: Pick<FieldDef, "type" | "options">, a: FieldValue | undefined, b: FieldValue | undefined): number {
  const empty = (v: FieldValue | undefined) => v === undefined || (Array.isArray(v) && v.length === 0);
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
  if (field.type === "number") return Number(a) - Number(b);
  if (field.type === "checkbox") return 0;
  // Choices follow the order of the options (e.g. Januar before Februar), not the alphabet.
  const pos = (v: FieldValue) => field.options.findIndex((o) => o.id === (Array.isArray(v) ? v[0] : v));
  if (field.type === "select" || field.type === "multi_select") return pos(a!) - pos(b!);
  return String(a).localeCompare(String(b), "de");
}
