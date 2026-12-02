import { describe, expect, it } from "vitest";
import { EMPTY_LIST_LAYOUT } from "./list-layout";
import { fromClickUpColumns, pickListView } from "./integrations/view-import";
import { resolveColumns, toggleColumn } from "./view-columns";

describe("pickListView", () => {
  it("takes the required list view, else the first list view; boards and empty answers give null", () => {
    const list = (name: string) => ({ type: "list", name, columns: { fields: [{ field: name }] } });
    expect(pickListView({ views: [{ type: "board" }, list("a"), list("b")], required_views: {} })?.columns).toEqual([{ field: "a" }]);
    expect(pickListView({ views: [list("a")], required_views: { list: list("req") } })?.columns).toEqual([{ field: "req" }]);
    expect(pickListView({ views: [{ type: "board" }] })).toBeNull();
    expect(pickListView(null)).toBeNull();
    expect(pickListView({ views: [{ type: "list" }] })).toEqual({ columns: [] });
  });
});

describe("fromClickUpColumns", () => {
  it("keeps ClickUp's order and widths, maps built-in and field columns, drops hidden and unknown ones", () => {
    const fields = new Map([["a1", "F-A"], ["a2", "F-A"], ["b", "F-B"]]);
    const result = fromClickUpColumns(
      [
        { field: "cf_b", idx: 2, width: 120, hidden: false },
        { field: "assignee", idx: 0, width: 160, hidden: false },
        { field: "cf_a1", idx: 1, hidden: false },
        { field: "cf_a2", idx: 3, hidden: false }, // same field here as cf_a1
        { field: "dueDate", idx: 4, hidden: true },
        { field: "timeTracked", idx: 5, hidden: false },
        { field: "cf_unknown", idx: 6, hidden: false },
        { field: "name", idx: 7, hidden: true },
        { field: "priority", idx: 8, width: 9999 },
      ],
      (id) => fields.get(id),
    );
    expect(result).toEqual({ columns: ["assignee", "F-A", "F-B", "priority"], widths: { assignee: 160, "F-B": 120, priority: 640 } });
  });
});

describe("resolveColumns", () => {
  const base = { viewKey: "list-1", hidden: ["comments"], legacyFields: ["F-B"], fieldIds: ["F-A", "F-B"] };
  const clickUp = { columns: ["assignee", "F-A", "gone"], widths: { "F-A": 200 } };

  it("ClickUp's columns for everyone; ids that are gone drop out; own widths win", () => {
    expect(resolveColumns({ ...base, viewDefault: clickUp, layout: { ...EMPTY_LIST_LAYOUT, widths: { assignee: 96 } } })).toEqual({ columns: ["assignee", "F-A"], widths: { "F-A": 200, assignee: 96 } });
  });

  it("a person's own set for the view wins", () => {
    const layout = { ...EMPTY_LIST_LAYOUT, views: { "list-1": ["F-B", "status"] } };
    expect(resolveColumns({ ...base, viewDefault: clickUp, layout }).columns).toEqual(["F-B", "status"]);
  });

  it("without both: the older settings (hidden built-ins, fields per space, saved order), status as the icon only", () => {
    const layout = { ...EMPTY_LIST_LAYOUT, order: ["F-B", "due"] };
    expect(resolveColumns({ ...base, viewDefault: null, layout }).columns).toEqual(["F-B", "due", "assignee", "responsible", "priority"]);
  });
});

it("toggleColumn: on goes to the end, off drops out", () => {
  expect(toggleColumn(["a", "b"], "c", true)).toEqual(["a", "b", "c"]);
  expect(toggleColumn(["a", "b"], "a", true)).toEqual(["a", "b"]);
  expect(toggleColumn(["a", "b"], "a", false)).toEqual(["b"]);
});
