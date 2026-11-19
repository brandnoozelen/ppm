// Custom fields ("Benutzerdefinierte Felder", ADR 017). Plain and client-safe: the types, the value
// rules and how a value reads. The server checks every value with normalizeFieldValue before it is
// stored; the browser uses the same rules for the editors.

import { MAX_CUSTOM_FIELD_OPTIONS, MAX_CUSTOM_FIELD_TEXT, MAX_EXTRA_ASSIGNEES } from "@/lib/limits";

export const FIELD_TYPES = ["text", "number", "date", "checkbox", "url", "select", "multi_select", "people"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const isFieldType = (v: unknown): v is FieldType => typeof v === "string" && (FIELD_TYPES as readonly string[]).includes(v);

export type FieldOption = { id: string; name: string; color: string };
/** Number fields: a unit shown after the value (e.g. "€", "%", "Stück") and the decimals shown. */
export type FieldConfig = { unit?: string; decimals?: number };

export type FieldDef = {
  id: string;
  name: string;
  type: FieldType;
  options: FieldOption[];
  config: FieldConfig;
  /** null: the field applies to every space; otherwise only to these spaces (project ids). */
  spaceIds: string[] | null;
  sort: string;
};

/** Stored value per type: text/url/date → string, number → number, checkbox → true, select → option id, multi_select/people → ids. */
export type FieldValue = string | number | boolean | string[];
export type FieldValues = Record<string, FieldValue>;

export const MAX_PEOPLE_IN_FIELD = MAX_EXTRA_ASSIGNEES + 1;

export const appliesTo = (field: Pick<FieldDef, "spaceIds">, projectId: string) => field.spaceIds === null || field.spaceIds.includes(projectId);
export const fieldsForSpace = (fields: FieldDef[], projectId: string) => fields.filter((f) => appliesTo(f, projectId));

export type FieldValueProblem = "invalid_value" | "unknown_option" | "too_long";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/**
 * The value to store, `null` to clear it, or a problem. Empty input ("" / [] / false) clears the
 * field, so "no value" is always one state: no row.
 */
export function normalizeFieldValue(field: Pick<FieldDef, "type" | "options">, raw: unknown): { value: FieldValue | null } | { problem: FieldValueProblem } {
  if (raw === null || raw === undefined) return { value: null };
  switch (field.type) {
    case "text": {
      if (typeof raw !== "string") return { problem: "invalid_value" };
      if (raw.length > MAX_CUSTOM_FIELD_TEXT) return { problem: "too_long" };
      return { value: raw.trim() === "" ? null : raw };
    }
    case "url": {
      if (typeof raw !== "string") return { problem: "invalid_value" };
      const s = raw.trim();
      if (s === "") return { value: null };
      if (s.length > 2000) return { problem: "too_long" };
      try {
        const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
        if (u.protocol !== "https:" && u.protocol !== "http:" && u.protocol !== "mailto:") return { problem: "invalid_value" };
        return { value: u.href };
      } catch {
        return { problem: "invalid_value" };
      }
    }
    case "number": {
      const n = typeof raw === "string" ? (raw.trim() === "" ? null : Number(raw.replace(",", "."))) : raw;
      if (n === null) return { value: null };
      if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1e12) return { problem: "invalid_value" };
      return { value: n };
    }
    case "date": {
      if (typeof raw !== "string") return { problem: "invalid_value" };
      if (raw === "") return { value: null };
      return isDate(raw) ? { value: raw } : { problem: "invalid_value" };
    }
    case "checkbox": {
      if (typeof raw !== "boolean") return { problem: "invalid_value" };
      return { value: raw ? true : null };
    }
    case "select": {
      if (typeof raw !== "string") return { problem: "invalid_value" };
      if (raw === "") return { value: null };
      return field.options.some((o) => o.id === raw) ? { value: raw } : { problem: "unknown_option" };
    }
    case "multi_select": {
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) return { problem: "invalid_value" };
      const ids = [...new Set(raw as string[])];
      if (ids.length > MAX_CUSTOM_FIELD_OPTIONS) return { problem: "too_long" };
      if (ids.some((id) => !field.options.some((o) => o.id === id))) return { problem: "unknown_option" };
      // Kept in the order of the options, so the same choice is always the same value.
      const ordered = field.options.filter((o) => ids.includes(o.id)).map((o) => o.id);
      return { value: ordered.length ? ordered : null };
    }
    case "people": {
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string" || x.length === 0 || x.length > 100)) return { problem: "invalid_value" };
      const ids = [...new Set(raw as string[])];
      if (ids.length > MAX_PEOPLE_IN_FIELD) return { problem: "too_long" };
      return { value: ids.length ? ids : null };
    }
  }
}

/** A value read as text (activity, MCP, CSV). People names come from `nameOf`. */
export function fieldValueText(field: Pick<FieldDef, "type" | "options" | "config">, value: FieldValue | null | undefined, nameOf: (userId: string) => string = (id) => id): string {
  if (value === null || value === undefined) return "";
  switch (field.type) {
    case "checkbox":
      return value === true ? "✓" : "";
    case "number": {
      const n = Number(value);
      const d = field.config.decimals;
      // German number format (3,49), as people in PPM read it.
      const text = n.toLocaleString("de-DE", d !== undefined ? { minimumFractionDigits: d, maximumFractionDigits: d } : { maximumFractionDigits: 10 });
      return field.config.unit ? `${text} ${field.config.unit}` : text;
    }
    case "select":
      return field.options.find((o) => o.id === value)?.name ?? "";
    case "multi_select":
      return (Array.isArray(value) ? value : []).map((id) => field.options.find((o) => o.id === id)?.name).filter(Boolean).join(", ");
    case "people":
      return (Array.isArray(value) ? value : []).map(nameOf).join(", ");
    default:
      return String(value);
  }
}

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
