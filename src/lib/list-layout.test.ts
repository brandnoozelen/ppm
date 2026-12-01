import { describe, expect, it } from "vitest";
import { cleanListLayout, clampColumnWidth, COLUMN_MAX, COLUMN_MIN, moveColumn, orderColumns } from "./list-layout";

describe("cleanListLayout", () => {
  it("keeps well-formed entries and drops the rest", () => {
    expect(
      cleanListLayout({
        order: ["status", "due", "status", 5, "bad id!"],
        widths: { status: 120, due: 5, x: 9999, "bad id!": 100, prio: "wide" },
        fields: { p1: ["f1", "f1", 3], "bad id!": ["f2"] },
        views: { l1: ["assignee", "f1", "assignee", 7], "bad id!": ["due"] },
        calcs: ["f1", "f1", 2],
      }),
    ).toEqual({ order: ["status", "due"], widths: { status: 120, due: COLUMN_MIN, x: COLUMN_MAX }, fields: { p1: ["f1"] }, views: { l1: ["assignee", "f1"] }, calcs: ["f1"] });
  });

  it.each([null, "x", [], 3])("turns %j into an empty layout", (v) => {
    expect(cleanListLayout(v)).toEqual({ order: [], widths: {}, fields: {}, views: {}, calcs: [] });
  });
});

describe("orderColumns", () => {
  it("follows the saved order; unknown columns keep their default place after the known ones", () => {
    expect(orderColumns(["status", "assignee", "due", "f1"], ["due", "status"])).toEqual(["due", "status", "assignee", "f1"]);
    expect(orderColumns(["status", "assignee"], [])).toEqual(["status", "assignee"]);
  });
});

describe("moveColumn", () => {
  it("moves a visible column and keeps hidden ones in the saved order", () => {
    expect(moveColumn(["status", "assignee", "due"], ["status", "priority", "assignee", "due"], "due", 0)).toEqual(["due", "status", "assignee", "priority"]);
    expect(moveColumn(["status", "assignee"], [], "status", 5)).toEqual(["assignee", "status"]);
    expect(moveColumn(["status"], ["x"], "missing", 0)).toEqual(["x"]);
  });
});

it("clamps widths", () => {
  expect(clampColumnWidth(10)).toBe(COLUMN_MIN);
  expect(clampColumnWidth(150.4)).toBe(150);
  expect(clampColumnWidth(5000)).toBe(COLUMN_MAX);
});
