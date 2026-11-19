import { describe, expect, it } from "vitest";
import { compareFieldValues, fieldsForSpace, fieldValueText, normalizeFieldValue, type FieldDef } from "./custom-fields";

const opts = [{ id: "jan", name: "Januar", color: "#FF6B5B" }, { id: "feb", name: "Februar", color: "#3A86FF" }, { id: "mar", name: "März", color: "#8AC926" }];
const field = (type: FieldDef["type"], extra: Partial<FieldDef> = {}): FieldDef => ({ id: "f", name: "F", type, options: opts, config: {}, spaceIds: null, sort: "a0", ...extra });
const value = (type: FieldDef["type"], raw: unknown) => normalizeFieldValue(field(type), raw);

describe("normalizeFieldValue", () => {
  it("empty input clears every type", () => {
    for (const [type, raw] of [["text", "  "], ["url", ""], ["number", ""], ["date", ""], ["checkbox", false], ["select", ""], ["multi_select", []], ["people", []]] as const) {
      expect(value(type, raw)).toEqual({ value: null });
    }
    expect(value("text", null)).toEqual({ value: null });
  });

  it("numbers accept a German comma and refuse junk", () => {
    expect(value("number", "3,49")).toEqual({ value: 3.49 });
    expect(value("number", 12)).toEqual({ value: 12 });
    expect(value("number", "zwölf")).toEqual({ problem: "invalid_value" });
    expect(value("number", Infinity)).toEqual({ problem: "invalid_value" });
  });

  it("dates must be real days", () => {
    expect(value("date", "2026-02-28")).toEqual({ value: "2026-02-28" });
    expect(value("date", "2026-02-30")).toEqual({ problem: "invalid_value" });
  });

  it("links get https:// and only web/mail schemes", () => {
    expect(value("url", "brandnooz.de/box")).toEqual({ value: "https://brandnooz.de/box" });
    expect(value("url", "javascript:alert(1)")).toEqual({ problem: "invalid_value" });
  });

  it("dropdown and labels only take known options; labels follow the option order", () => {
    expect(value("select", "feb")).toEqual({ value: "feb" });
    expect(value("select", "dez")).toEqual({ problem: "unknown_option" });
    expect(value("multi_select", ["mar", "jan", "mar"])).toEqual({ value: ["jan", "mar"] });
    expect(value("multi_select", ["x"])).toEqual({ problem: "unknown_option" });
  });

  it("text has a length limit", () => {
    expect(value("text", "x".repeat(5001))).toEqual({ problem: "too_long" });
  });
});

describe("reading and sorting", () => {
  it("shows values as text", () => {
    expect(fieldValueText(field("number", { config: { unit: "€", decimals: 2 } }), 3.5)).toBe("3,50 €");
    expect(fieldValueText(field("multi_select"), ["jan", "mar"])).toBe("Januar, März");
    expect(fieldValueText(field("people"), ["u1"], () => "Lea")).toBe("Lea");
    expect(fieldValueText(field("checkbox"), true)).toBe("✓");
  });

  it("dropdowns sort by option order, empty last", () => {
    const f = field("select");
    expect(["mar", undefined, "jan"].sort((a, b) => compareFieldValues(f, a, b))).toEqual(["jan", "mar", undefined]);
  });

  it("fields for a space: all-space fields and those listing it", () => {
    const all = field("text", { id: "a" });
    const box = field("text", { id: "b", spaceIds: ["box"] });
    expect(fieldsForSpace([all, box], "it").map((f) => f.id)).toEqual(["a"]);
    expect(fieldsForSpace([all, box], "box").map((f) => f.id)).toEqual(["a", "b"]);
  });
});
