import { describe, expect, it } from "vitest";
import {
  applyProjectMove,
  computeFolderMove,
  computeListMove,
  computeProjectMove,
  computeSpaceFolderMove,
  listDndId,
  spaceFolderDndId,
  folderDndId,
  projectDndId,
  projectsIn,
  sortByKey,
  type FolderItem,
  type ListItem,
  type ProjectItem,
  type SpaceFolderItem,
} from "./model";

const p = (id: string, folderId: string | null, sort: string): ProjectItem => ({
  id, name: id, key: id.toUpperCase(), color: "#FF6B5B", icon: null, folderId, sort, openCount: 0,
});

// root: a, b, c   folder F: x, y
const projects = [p("a", null, "a0"), p("b", null, "a1"), p("c", null, "a2"), p("x", "F", "a0"), p("y", "F", "a1")];
const order = (list: ProjectItem[], folder: string | null) => projectsIn(list, folder).map((q) => q.id);
const move = (active: string, over: string) => {
  const m = computeProjectMove(projects, active, over);
  return m ? applyProjectMove(projects, m) : projects;
};

describe("computeProjectMove", () => {
  it("moves down within the same list", () => {
    expect(order(move("a", projectDndId("c")), null)).toEqual(["b", "c", "a"]);
    expect(order(move("a", projectDndId("b")), null)).toEqual(["b", "a", "c"]);
  });

  it("moves up within the same list", () => {
    expect(order(move("c", projectDndId("a")), null)).toEqual(["c", "a", "b"]);
  });

  it("moves into another list before the target", () => {
    const next = move("b", projectDndId("y"));
    expect(order(next, "F")).toEqual(["x", "b", "y"]);
    expect(order(next, null)).toEqual(["a", "c"]);
  });

  it("drops on a folder → end of that folder", () => {
    const next = move("a", folderDndId("F"));
    expect(order(next, "F")).toEqual(["x", "y", "a"]);
  });

  it("ignores drops on itself or on its own folder", () => {
    expect(computeProjectMove(projects, "a", projectDndId("a"))).toBeNull();
    expect(computeProjectMove(projects, "x", folderDndId("F"))).toBeNull();
  });
});

describe("computeFolderMove", () => {
  const folders: FolderItem[] = [
    { id: "F1", name: "1", sort: "a0" },
    { id: "F2", name: "2", sort: "a1" },
    { id: "F3", name: "3", sort: "a2" },
  ];
  const apply = (a: string, o: string) => {
    const m = computeFolderMove(folders, a, o)!;
    return sortByKey(folders.map((f) => (f.id === m.folderId ? { ...f, sort: m.sort } : f))).map((f) => f.id);
  };

  it("reorders folders down and up", () => {
    expect(apply("F1", "F3")).toEqual(["F2", "F3", "F1"]);
    expect(apply("F3", "F1")).toEqual(["F3", "F1", "F2"]);
  });
});

describe("folders and lists inside a space", () => {
  const sf = (id: string, projectId: string, sort: string): SpaceFolderItem => ({ id, projectId, name: id, sort });
  const l = (id: string, projectId: string, folderId: string | null, sort: string): ListItem => ({ id, projectId, folderId, name: id, sort, openCount: 0 });
  // Space P: folders A, B; lists a1, a2 in A, loose l1; space Q: folder C, list q1
  const folders = [sf("A", "P", "a0"), sf("B", "P", "a1"), sf("C", "Q", "a0")];
  const lists = [l("a1", "P", "A", "a0"), l("a2", "P", "A", "a1"), l("l1", "P", null, "a0"), l("q1", "Q", "C", "a0")];

  it("reorders folders within their space only", () => {
    const m = computeSpaceFolderMove(folders, "A", "B");
    expect(m?.folderId).toBe("A");
    expect(m!.sort > "a1").toBe(true);
    expect(computeSpaceFolderMove(folders, "A", "C")).toBeNull();
  });

  it("moves a list among its siblings, into another folder or out of it", () => {
    const down = computeListMove(lists, folders, "a1", listDndId("a2"));
    expect(down).toMatchObject({ listId: "a1", folderId: "A" });
    expect(down!.sort > "a1").toBe(true);
    expect(computeListMove(lists, folders, "l1", spaceFolderDndId("B"))).toMatchObject({ listId: "l1", folderId: "B" });
    const out = computeListMove(lists, folders, "a2", listDndId("l1"));
    expect(out).toMatchObject({ listId: "a2", folderId: null });
    expect(out!.sort < "a0").toBe(true);
  });

  it("never moves a list into another space or onto itself", () => {
    expect(computeListMove(lists, folders, "a1", spaceFolderDndId("C"))).toBeNull();
    expect(computeListMove(lists, folders, "a1", listDndId("q1"))).toBeNull();
    expect(computeListMove(lists, folders, "a1", listDndId("a1"))).toBeNull();
    expect(computeListMove(lists, folders, "a1", spaceFolderDndId("A"))).toBeNull();
  });
});
