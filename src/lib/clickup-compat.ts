// ClickUp-compatible API (ADR 020): input in ClickUp's shapes → PPM values. Pure, unit-tested.
import type { FieldDef } from "./custom-fields";
import { berlinDay } from "./integrations/mapping";

/** ClickUp error body ({ err, ECODE }) – what ClickUp clients check. */
export const clickUpError = (status: number, err: string, ecode: string) => Response.json({ err, ECODE: ecode }, { status, headers: { "Cache-Control": "no-store" } });

/** Unix ms (number or string) → "YYYY-MM-DD" in Berlin; null clears; undefined = not given; "bad" = invalid. */
export function dayFromMs(v: unknown): string | null | undefined | "bad" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return "bad";
  const d = new Date(String(Math.trunc(n)).length <= 10 ? n * 1000 : n);
  return Number.isNaN(d.getTime()) ? "bad" : berlinDay(d);
}

/** Text of a task body: markdown_content / markdown_description win over description (as in ClickUp). */
export function bodyText(body: Record<string, unknown>): string | undefined {
  for (const k of ["markdown_content", "markdown_description", "description"]) {
    const v = body[k];
    if (typeof v === "string") return v;
  }
  return undefined;
}

/**
 * A custom field value as ClickUp clients send it (POST /task/{id}/field/{field_id}, custom_fields on
 * create) → the raw value normalizeFieldValue checks. Dropdown: option id, orderindex or name;
 * labels: list of ids or names; dates: Unix ms; people: { add, rem } or a list (resolved by the
 * caller); checkbox: true/"true". `current` is the stored value (people add/remove).
 */
export function fieldInput(field: FieldDef, value: unknown, person: (id: unknown) => string | null, current?: unknown): unknown {
  if (value === null || value === undefined) return null;
  const option = (v: unknown) => {
    const s = String(v).trim();
    const byId = field.options.find((o) => o.id === s || o.name.toLowerCase() === s.toLowerCase());
    if (byId) return byId.id;
    const n = typeof v === "number" ? v : /^\d+$/.test(s) ? Number(s) : NaN;
    return Number.isInteger(n) ? (field.options[n]?.id ?? s) : s;
  };
  switch (field.type) {
    case "select":
      return option(value);
    case "multi_select":
      return (Array.isArray(value) ? value : [value]).map(option);
    case "date": {
      const day = dayFromMs(value);
      return day === "bad" ? "invalid" : day;
    }
    case "checkbox":
      return value === true || value === "true" || value === 1 || value === "1";
    case "number":
      return typeof value === "number" ? value : String(value);
    case "people": {
      const ids = (list: unknown) => (Array.isArray(list) ? list.map((x) => person(typeof x === "object" && x ? (x as { id?: unknown }).id : x)) : []);
      if (Array.isArray(value)) return ids(value).map((id) => id ?? "unknown");
      const v = value as { add?: unknown; rem?: unknown };
      const now = Array.isArray(current) ? (current as string[]) : [];
      const rem = ids(v.rem).filter(Boolean);
      const add = ids(v.add).map((id) => id ?? "unknown");
      return [...now.filter((id) => !rem.includes(id)), ...add.filter((id) => !now.includes(id))];
    }
    default:
      return typeof value === "string" ? value : String(value);
  }
}
