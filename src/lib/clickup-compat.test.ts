import { describe, expect, it } from "vitest";
import { bodyText, dayFromMs, fieldInput } from "./clickup-compat";
import type { FieldDef } from "./custom-fields";

const field = (type: FieldDef["type"]): FieldDef => ({
  id: "f",
  name: "Monat",
  type,
  options: [
    { id: "o-apr", name: "April", color: "#FF6B5B" },
    { id: "o-mai", name: "Mai", color: "#3A86FF" },
  ],
  config: {},
  spaceIds: null,
  sort: "a0",
});
const person = (id: unknown) => ({ "4711": "u-mia", "u-lea": "u-lea" })[String(id)] ?? null;

describe("ClickUp input", () => {
  it("dates: Unix ms or seconds → Berlin day; null clears; junk is refused", () => {
    expect(dayFromMs(Date.parse("2026-05-14T23:30:00Z"))).toBe("2026-05-15");
    expect(dayFromMs("1767225600")).toBe("2026-01-01");
    expect(dayFromMs(null)).toBeNull();
    expect(dayFromMs(undefined)).toBeUndefined();
    expect(dayFromMs("morgen")).toBe("bad");
  });

  it("markdown wins over plain description", () => {
    expect(bodyText({ description: "a", markdown_content: "**a**" })).toBe("**a**");
    expect(bodyText({ description: "" })).toBe("");
    expect(bodyText({})).toBeUndefined();
  });

  it("dropdown by option id, orderindex or name; labels as lists", () => {
    expect(fieldInput(field("select"), "o-mai", person)).toBe("o-mai");
    expect(fieldInput(field("select"), 1, person)).toBe("o-mai");
    expect(fieldInput(field("select"), "april", person)).toBe("o-apr");
    expect(fieldInput(field("select"), "Dezember", person)).toBe("Dezember");
    expect(fieldInput(field("multi_select"), ["Mai", "o-apr"], person)).toEqual(["o-mai", "o-apr"]);
  });

  it("people: { add, rem } on top of the stored value, unknown people stay visible as errors", () => {
    expect(fieldInput(field("people"), { add: [4711], rem: ["u-lea"] }, person, ["u-lea"])).toEqual(["u-mia"]);
    expect(fieldInput(field("people"), [{ id: 4711 }], person)).toEqual(["u-mia"]);
    expect(fieldInput(field("people"), [999], person)).toEqual(["unknown"]);
  });

  it("checkbox, number, date, null", () => {
    expect(fieldInput(field("checkbox"), "true", person)).toBe(true);
    expect(fieldInput(field("number"), "3.49", person)).toBe("3.49");
    expect(fieldInput(field("date"), Date.parse("2026-05-15T08:00:00Z"), person)).toBe("2026-05-15");
    expect(fieldInput(field("text"), null, person)).toBeNull();
  });
});
