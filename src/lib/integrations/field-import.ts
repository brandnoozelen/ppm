// Custom fields from another tool onto inhouseticket fields (ADR 017/018). Pure: reads one field of
// one task and says what to store; the sync writer creates fields and options and writes values.
// Types and value shapes are ClickUp's (API v2, task `custom_fields`), the only source so far.

import type { FieldConfig, FieldType } from "../custom-fields";
import { MAX_CUSTOM_FIELD_NAME, MAX_CUSTOM_FIELD_TEXT } from "../limits";
import { MAX_TIMING_RULE } from "../timing";
import { berlinDay } from "./mapping";
import type { ExternalField, ExternalPerson } from "./types";

/**
 * Local type for a ClickUp field type; null = not carried over: computed fields (formula,
 * progress), relations to other tasks, files, buttons and votes have no local counterpart.
 */
export function localFieldType(type: string): FieldType | null {
  switch (type) {
    case "drop_down":
      return "select";
    case "labels":
      return "multi_select";
    case "text":
    case "short_text":
    case "email":
    case "phone":
    case "location":
      return "text";
    case "number":
    case "currency":
    case "emoji":
      return "number";
    case "date":
      return "date";
    case "checkbox":
      return "checkbox";
    case "url":
      return "url";
    case "users":
      return "people";
    default:
      return null;
  }
}

/** Fields the team retired in ClickUp ("ALT: …") stay behind (decided 19.11.2026). */
export const isRetiredField = (name: string) => /^\s*alt\s*:/i.test(name);

const CURRENCY_UNITS: Record<string, string> = { EUR: "€", USD: "$", GBP: "£", CHF: "CHF" };

export type FieldDefinition = { name: string; type: FieldType; options: Array<{ name: string; color?: string }>; config: FieldConfig };

/** Definition for a new local field, or null when the field is not carried over. */
export function fieldDefinition(field: ExternalField): FieldDefinition | null {
  const type = localFieldType(field.type);
  const name = field.name.replace(/\s+/g, " ").trim().slice(0, MAX_CUSTOM_FIELD_NAME).trim();
  if (!type || !name || isRetiredField(name) || isTimingField(name)) return null;
  const config: FieldConfig = {};
  if (field.type === "currency") {
    config.unit = field.currency ? (CURRENCY_UNITS[field.currency] ?? field.currency) : "€";
    config.decimals = field.precision ?? 2;
  } else if (type === "number" && field.precision !== null) config.decimals = field.precision;
  const options = type === "select" || type === "multi_select" ? optionsInOrder(field).map((o) => ({ name: o.name, ...(o.color ? { color: o.color.toUpperCase() } : {}) })) : [];
  return { name, type, options, config };
}

function optionsInOrder(field: ExternalField) {
  return [...field.options].sort((a, b) => (a.orderindex ?? Number.MAX_SAFE_INTEGER) - (b.orderindex ?? Number.MAX_SAFE_INTEGER));
}

/** What a field holds, independent of the local type it lands in. */
export type FieldReading =
  | { kind: "empty" }
  | { kind: "names"; names: string[] }
  | { kind: "text"; text: string }
  | { kind: "number"; value: number }
  | { kind: "date"; day: string }
  | { kind: "bool"; value: boolean }
  | { kind: "people"; people: ExternalPerson[] };

const EMPTY: FieldReading = { kind: "empty" };

const isBlank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toPeople(v: unknown): ExternalPerson[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((u) => (u && typeof u === "object" ? (u as Record<string, unknown>) : {}))
    .map((u) => {
      const id = typeof u.id === "number" || typeof u.id === "string" ? String(u.id) : "";
      const email = typeof u.email === "string" ? u.email.trim().toLowerCase() : "";
      const name = typeof u.username === "string" ? u.username.trim() : "";
      return id ? { id, name: name || email || id, email: email || null } : null;
    })
    .filter((p): p is ExternalPerson => p !== null);
}

/**
 * The value of one ClickUp field. Dropdown values are the option's `orderindex` (older answers:
 * its id), labels a list of option ids, dates Unix ms, money and numbers numbers or strings.
 * Unknown shapes read as empty – a value is never invented.
 */
export function readField(field: ExternalField): FieldReading {
  const v = field.value;
  if (isBlank(v)) return EMPTY;
  switch (field.type) {
    case "drop_down": {
      const n = toNumber(v);
      const option = field.options.find((o) => o.id === v) ?? (n !== null ? field.options.find((o) => o.orderindex === n) : undefined);
      return option ? { kind: "names", names: [option.name] } : EMPTY;
    }
    case "labels": {
      const ids = Array.isArray(v) ? v.map(String) : [];
      const names = optionsInOrder(field).filter((o) => ids.includes(o.id)).map((o) => o.name);
      return names.length ? { kind: "names", names } : EMPTY;
    }
    case "number":
    case "currency":
    case "emoji": {
      const n = toNumber(v);
      return n === null ? EMPTY : { kind: "number", value: n };
    }
    case "date": {
      const n = toNumber(v);
      if (n === null) return EMPTY;
      const d = new Date(String(Math.trunc(n)).length <= 10 ? n * 1000 : n);
      return Number.isNaN(d.getTime()) ? EMPTY : { kind: "date", day: berlinDay(d) };
    }
    case "checkbox":
      return { kind: "bool", value: v === true || v === "true" || v === 1 || v === "1" };
    case "users": {
      const people = toPeople(v);
      return people.length ? { kind: "people", people } : EMPTY;
    }
    case "location": {
      const address = v && typeof v === "object" ? (v as Record<string, unknown>).formatted_address : null;
      return typeof address === "string" && address.trim() ? { kind: "text", text: address.trim() } : EMPTY;
    }
    default: {
      if (typeof v === "string") return v.trim() ? { kind: "text", text: v.trim() } : EMPTY;
      if (typeof v === "number" && Number.isFinite(v)) return { kind: "text", text: String(v) };
      return EMPTY;
    }
  }
}

const YES = "Ja";

/**
 * What to store for a reading in a local field of `type` (fields with the same name from several
 * spaces become one field, so the types can differ – e.g. a checkbox in one space, a dropdown in
 * another). `options`: option names the select types need (the writer adds missing ones);
 * `people`: to map to members; `value`: the raw value for normalizeFieldValue; `skip`: does not fit.
 */
export type PlannedValue = { kind: "clear" } | { kind: "value"; value: unknown } | { kind: "options"; names: string[] } | { kind: "people"; people: ExternalPerson[] } | { kind: "skip" };

export function planValue(reading: FieldReading, type: FieldType): PlannedValue {
  if (reading.kind === "empty") return { kind: "clear" };
  const asText = (): string | null => {
    switch (reading.kind) {
      case "names":
        return reading.names.join(", ");
      case "text":
        return reading.text;
      case "number":
        return String(reading.value).replace(".", ",");
      case "date":
        return reading.day;
      case "bool":
        return reading.value ? YES : null;
      case "people":
        return reading.people.map((p) => p.name).join(", ");
    }
  };
  switch (type) {
    case "select":
    case "multi_select": {
      const names = reading.kind === "names" ? reading.names : reading.kind === "bool" ? (reading.value ? [YES] : []) : [asText()].filter((x): x is string => Boolean(x));
      const clean = names.map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean);
      if (!clean.length) return { kind: "clear" };
      return { kind: "options", names: type === "select" ? clean.slice(0, 1) : clean };
    }
    case "text": {
      const text = asText();
      return text ? { kind: "value", value: text.length > MAX_CUSTOM_FIELD_TEXT ? text.slice(0, MAX_CUSTOM_FIELD_TEXT - 1).trimEnd() + "…" : text } : { kind: "clear" };
    }
    case "url":
      return reading.kind === "text" ? { kind: "value", value: reading.text } : { kind: "skip" };
    case "number": {
      if (reading.kind === "number") return { kind: "value", value: reading.value };
      const n = reading.kind === "text" ? toNumber(reading.text) : null;
      return n === null ? { kind: "skip" } : { kind: "value", value: n };
    }
    case "date":
      return reading.kind === "date" ? { kind: "value", value: reading.day } : { kind: "skip" };
    case "checkbox":
      return reading.kind === "bool" ? (reading.value ? { kind: "value", value: true } : { kind: "clear" }) : reading.kind === "names" ? { kind: "value", value: true } : { kind: "skip" };
    case "people":
      return reading.kind === "people" ? { kind: "people", people: reading.people } : { kind: "skip" };
  }
}

/**
 * Timing (ADR 022): ClickUp's relation "Timing" (to a task in the box's "Timings" list) and the text
 * "Timing in Worten" become the task's key date and rule instead of custom fields. `present`: the
 * task's list has the fields at all – without them nothing is changed.
 */
export const TIMING_RULE_FIELD = "timing in worten";
export const TIMING_LINK_FIELD = "timing";

export function isTimingField(name: string) {
  const n = name.replace(/\s+/g, " ").trim().toLowerCase();
  return n === TIMING_RULE_FIELD || n === TIMING_LINK_FIELD;
}

export function timingOf(fields: ExternalField[]): { present: boolean; rule: string | null; anchorExternalId: string | null } {
  const byName = (n: string) => fields.find((f) => f.name.replace(/\s+/g, " ").trim().toLowerCase() === n);
  const ruleField = byName(TIMING_RULE_FIELD);
  const linkField = byName(TIMING_LINK_FIELD);
  const text = ruleField && typeof ruleField.value === "string" ? ruleField.value.replace(/\s+/g, " ").trim().slice(0, MAX_TIMING_RULE) : "";
  const linked = linkField && Array.isArray(linkField.value) ? (linkField.value as unknown[]) : [];
  const first = linked.map((v) => (v && typeof v === "object" ? (v as { id?: unknown }).id : v)).find((id) => typeof id === "string" && id.length > 0 && id.length <= 100) as string | undefined;
  return { present: Boolean(ruleField || linkField), rule: text || null, anchorExternalId: first ?? null };
}
