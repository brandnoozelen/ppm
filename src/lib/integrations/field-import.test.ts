import { describe, expect, it } from "vitest";
import { fieldDefinition, isRetiredField, localFieldType, planValue, readField, timingOf } from "./field-import";
import type { ExternalField } from "./types";

const field = (over: Partial<ExternalField>): ExternalField => ({ id: "f", name: "Feld", type: "text", options: [], currency: null, precision: null, value: null, ...over });
const monat = (value: unknown) =>
  field({
    name: "Monat",
    type: "drop_down",
    options: [
      { id: "b", name: "Februar", color: "#3a86ff", orderindex: 1 },
      { id: "a", name: "Januar", color: null, orderindex: 0 },
    ],
    value,
  });

describe("definitions", () => {
  it("maps ClickUp types; computed fields, relations and files stay behind", () => {
    expect(localFieldType("drop_down")).toBe("select");
    expect(localFieldType("labels")).toBe("multi_select");
    expect(localFieldType("currency")).toBe("number");
    expect(localFieldType("users")).toBe("people");
    for (const t of ["formula", "automatic_progress", "manual_progress", "list_relationship", "tasks", "attachment"]) expect(localFieldType(t)).toBeNull();
  });

  it("dropdown options in ClickUp order, money with unit and decimals, retired fields skipped", () => {
    expect(fieldDefinition(monat(null))).toEqual({ name: "Monat", type: "select", options: [{ name: "Januar" }, { name: "Februar", color: "#3A86FF" }], config: {} });
    expect(fieldDefinition(field({ name: "UVP", type: "currency", currency: "EUR", precision: 2 }))?.config).toEqual({ unit: "€", decimals: 2 });
    expect(isRetiredField("ALT: Lieferant")).toBe(true);
    expect(isRetiredField("Alternative")).toBe(false);
    expect(fieldDefinition(field({ name: "alt:Lieferant" }))).toBeNull();
  });
});

describe("values", () => {
  it("dropdown by orderindex or option id; labels in option order", () => {
    expect(readField(monat(1))).toEqual({ kind: "names", names: ["Februar"] });
    expect(readField(monat("a"))).toEqual({ kind: "names", names: ["Januar"] });
    expect(readField(monat(7))).toEqual({ kind: "empty" });
    const labels = field({ type: "labels", options: [{ id: "x", name: "Chips", color: null, orderindex: null }, { id: "y", name: "Saft", color: null, orderindex: null }], value: ["y", "x", "gone"] });
    expect(readField(labels)).toEqual({ kind: "names", names: ["Chips", "Saft"] });
  });

  it("numbers, money, dates (Berlin day), checkboxes, people, location", () => {
    expect(readField(field({ type: "currency", value: "3.49" }))).toEqual({ kind: "number", value: 3.49 });
    expect(readField(field({ type: "date", value: "1767221999000" }))).toEqual({ kind: "date", day: "2025-12-31" });
    expect(readField(field({ type: "checkbox", value: "true" }))).toEqual({ kind: "bool", value: true });
    expect(readField(field({ type: "users", value: [{ id: 7, username: "Lea", email: "Lea@Firma.de" }] }))).toEqual({ kind: "people", people: [{ id: "7", name: "Lea", email: "lea@firma.de" }] });
    expect(readField(field({ type: "location", value: { formatted_address: "Hamburg" } }))).toEqual({ kind: "text", text: "Hamburg" });
    expect(readField(field({ type: "number", value: "" }))).toEqual({ kind: "empty" });
  });

  it("plans values for the local type – also when same-named fields differ in type", () => {
    expect(planValue({ kind: "names", names: ["Februar"] }, "select")).toEqual({ kind: "options", names: ["Februar"] });
    expect(planValue({ kind: "bool", value: true }, "select")).toEqual({ kind: "options", names: ["Ja"] });
    expect(planValue({ kind: "names", names: ["zertifiziert"] }, "checkbox")).toEqual({ kind: "value", value: true });
    expect(planValue({ kind: "bool", value: false }, "checkbox")).toEqual({ kind: "clear" });
    expect(planValue({ kind: "names", names: ["A", "B"] }, "text")).toEqual({ kind: "value", value: "A, B" });
    expect(planValue({ kind: "number", value: 3.5 }, "text")).toEqual({ kind: "value", value: "3,5" });
    expect(planValue({ kind: "text", text: "12" }, "number")).toEqual({ kind: "value", value: 12 });
    expect(planValue({ kind: "text", text: "viel" }, "number")).toEqual({ kind: "skip" });
    expect(planValue({ kind: "empty" }, "date")).toEqual({ kind: "clear" });
    expect(planValue({ kind: "text", text: "x".repeat(6000) }, "text")).toMatchObject({ kind: "value" });
  });
});

describe("timingOf (ADR 022)", () => {
  const f = (name: string, type: string, value: unknown) => ({ id: name, name, type, options: [], currency: null, precision: null, value });
  it("reads key date and rule; both are no custom fields", () => {
    expect(timingOf([f("Timing", "list_relationship", [{ id: "86c1", name: "Hauptversand" }]), f("Timing in Worten", "short_text", "  2 Tage   nach HV ")])).toEqual({ present: true, rule: "2 Tage nach HV", anchorExternalId: "86c1" });
    expect(timingOf([f("Timing in Worten", "short_text", null)])).toEqual({ present: true, rule: null, anchorExternalId: null });
    expect(timingOf([f("Monat", "drop_down", 1)])).toEqual({ present: false, rule: null, anchorExternalId: null });
    expect(fieldDefinition(f("Timing in Worten", "short_text", "x"))).toBeNull();
  });
});
