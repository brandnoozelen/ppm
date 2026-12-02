import { describe, expect, it } from "vitest";
import { MAX_DESCRIPTION, MAX_EXTRA_ASSIGNEES, MAX_SUBTASKS, MAX_TITLE } from "../limits";
import { berlinDay, desiredParents, foldChecklist, isResponsibleField, matchByName, mergeChecklist, nameResolver, matchPeople, suggestStatus, targetCategory, taskLabels, taskPeople, ticketFields } from "./mapping";
import type { ExternalTask } from "./types";

function task(over: Partial<ExternalTask> = {}): ExternalTask {
  return {
    id: "t1",
    ref: "t1",
    url: "https://app.clickup.com/t/t1",
    title: "Angebot schreiben",
    description: "",
    status: { name: "to do", type: "open", color: null },
    priority: 0,
    assignees: [],
    groupAssignees: [],
    creator: null,
    tags: [],
    parentId: null,
    spaceId: "s1",
    listId: "l1",
    listName: "Liste A",
    folderName: null,
    folderId: null,
    customFields: [],
    milestone: false,
    checklists: [],
    createdAt: null,
    updatedAt: null,
    doneAt: null,
    startAt: null,
    dueAt: null,
    ...over,
  };
}

describe("suggestStatus", () => {
  it.each([
    [{ name: "done", type: "custom" }, "Erledigt", "done"],
    [{ name: "Complete", type: "custom" }, "Erledigt", "done"],
    [{ name: "abgeschlossen", type: "custom" }, "Erledigt", "done"],
    [{ name: "archiv", type: "closed" }, "Erledigt", "done"],
    [{ name: "in progress", type: "custom" }, "In Arbeit", "active"],
    [{ name: "In Bearbeitung", type: "custom" }, "In Arbeit", "active"],
    [{ name: "to do", type: "custom" }, "Offen", "open"],
    [{ name: "Neu", type: "custom" }, "Offen", "open"],
    [{ name: "not started", type: "custom" }, "Offen", "open"],
    [{ name: "irgendwas", type: "open" }, "Offen", "open"],
    // Seen in a real CSV export (no status type there).
    [{ name: 'closed "archiv"', type: "" }, "Erledigt", "done"],
    [{ name: "Closed", type: "" }, "Erledigt", "done"],
    [{ name: "achived", type: "" }, "Erledigt", "done"],
    [{ name: "Archived", type: "" }, "Erledigt", "done"],
    [{ name: "archiv", type: "" }, "Erledigt", "done"],
    [{ name: "new", type: "" }, "Offen", "open"],
  ] as const)("%o → %s", (status, target, category) => {
    expect(suggestStatus(status)).toEqual({ target, category });
  });

  it("leaves unclear custom statuses as an own status with a guessed category", () => {
    expect(suggestStatus({ name: "Wartet auf Kunde", type: "custom" })).toEqual({ target: "own", category: "active" });
    expect(suggestStatus({ name: "Ideen", type: "custom" })).toEqual({ target: "own", category: "open" });
  });

  it("knows the category of every target", () => {
    expect(targetCategory("Erledigt", "open")).toBe("done");
    expect(targetCategory("Review", "open")).toBe("active");
    expect(targetCategory("own", "done")).toBe("done");
  });
});

describe("matchByName", () => {
  it("matches the exact name, ignoring case and spaces; shared names match nobody", () => {
    const match = matchByName([
      { id: "u1", name: "Ina  Example" },
      { id: "u2", name: "Tom Muster" },
      { id: "u3", name: "tom muster" },
    ]);
    expect(match(" ina example ")).toBe("u1");
    expect(match("Ina")).toBeNull();
    expect(match("Tom Muster")).toBeNull();
  });
});

describe("nameResolver", () => {
  it("uses a saved choice (also 'nobody') before the name; a former member falls back to the name", () => {
    const resolve = nameResolver([{ id: "u1", name: "Ina" }, { id: "u2", name: "Tom" }], new Map([["ina", "u2"], ["tom", null], ["max", "gone"]]));
    expect(resolve(" INA ")).toBe("u2");
    expect(resolve("Tom")).toBeNull();
    expect(resolve("Max")).toBeNull();
    expect(nameResolver([{ id: "u3", name: "Max" }], new Map([["max", "gone"]]))("Max")).toBe("u3");
  });
});

describe("matchPeople", () => {
  it("matches by e-mail, case-insensitive; no e-mail or no member → null", () => {
    const people = [
      { id: "1", name: "A", email: "Person.A@Firma.example" },
      { id: "2", name: "B", email: "b@extern.example" },
      { id: "3", name: "C", email: null },
    ];
    const map = matchPeople(people, [{ id: "u-a", email: "person.a@firma.example", name: "A" }]);
    expect([...map]).toEqual([["1", "u-a"], ["2", null], ["3", null]]);
  });
});

describe("taskLabels", () => {
  it("tags and milestone – unique and at most 50 characters; folder and list are no labels (ADR 018)", () => {
    const labels = taskLabels(task({ tags: ["UX", "ux", "x".repeat(60)], folderName: "Ordner", listName: "Liste A", milestone: true }));
    expect(labels).toEqual(["UX", "x".repeat(50), "Meilenstein"]);
  });
});

describe("ticketFields", () => {
  it("cuts to the limits and folds checklist items beyond MAX_SUBTASKS into the description", () => {
    const items = Array.from({ length: MAX_SUBTASKS + 2 }, (_, i) => ({ name: `Punkt ${i + 1}`, done: i === 0 }));
    const f = ticketFields(task({ title: "t".repeat(MAX_TITLE + 10), description: "d".repeat(MAX_DESCRIPTION), checklists: [{ name: "C", items }] }), "ClickUp")!;
    expect(f.title).toHaveLength(MAX_TITLE);
    expect(f.title.endsWith("…")).toBe(true);
    expect(f.checklist).toHaveLength(MAX_SUBTASKS);
    expect(f.checklist[0]).toEqual({ title: "Punkt 1", done: true });
    expect(f.description).toHaveLength(MAX_DESCRIPTION);
  });

  it("keeps folded checklist items when there is room", () => {
    const items = Array.from({ length: MAX_SUBTASKS + 1 }, (_, i) => ({ name: `Punkt ${i + 1}`, done: false }));
    const f = ticketFields(task({ description: "Text", checklists: [{ name: "C", items }] }), "ClickUp")!;
    expect(f.description).toBe(`Text\n\n**Weitere Checklisten-Punkte (aus ClickUp):**\n- [ ] Punkt ${MAX_SUBTASKS + 1}`);
  });

  it("skips tasks without a title and takes the due day in Berlin", () => {
    expect(ticketFields(task({ title: "   " }), "ClickUp")).toBeNull();
    // 23:30 UTC on 1 March is already 2 March in Berlin.
    expect(ticketFields(task({ dueAt: new Date("2026-03-01T23:30:00Z") }), "ClickUp")!.dueDate).toBe("2026-03-02");
    expect(berlinDay(new Date("2026-07-01T10:00:00Z"))).toBe("2026-07-01");
  });
});

describe("ticketFields start date", () => {
  it("keeps a start on or before the due day and drops one after it", () => {
    const start = new Date("2026-03-02T10:00:00Z");
    expect(ticketFields(task({ startAt: start, dueAt: new Date("2026-03-05T10:00:00Z") }), "ClickUp")!.startDate).toBe("2026-03-02");
    expect(ticketFields(task({ startAt: start, dueAt: null }), "ClickUp")!.startDate).toBe("2026-03-02");
    expect(ticketFields(task({ startAt: start, dueAt: new Date("2026-03-01T10:00:00Z") }), "ClickUp")!.startDate).toBeNull();
  });
});

describe("taskPeople", () => {
  it("first matched person leads, the rest follow unique and capped", () => {
    expect(taskPeople([null, "a", "b", "a", null, "c"])).toEqual({ assigneeId: "a", extraAssigneeIds: ["b", "c"] });
    expect(taskPeople([null])).toEqual({ assigneeId: null, extraAssigneeIds: [] });
    const many = Array.from({ length: MAX_EXTRA_ASSIGNEES + 5 }, (_, i) => `u${i}`);
    expect(taskPeople(many).extraAssigneeIds).toHaveLength(MAX_EXTRA_ASSIGNEES);
  });
});

describe("desiredParents", () => {
  const ref = (externalId: string, externalParentId: string | null, projectId = "p1") => ({ externalId, externalParentId, localId: `L-${externalId}`, projectId });

  it("hangs every descendant under its top-most synced ancestor", () => {
    const map = desiredParents([ref("c", "b"), ref("b", "a"), ref("a", null), ref("x", null)]);
    expect(map.get("L-a")).toBeNull();
    expect(map.get("L-b")).toBe("L-a");
    expect(map.get("L-c")).toBe("L-a");
    expect(map.get("L-x")).toBeNull();
  });

  it("stays top-level when the parent was not synced or sits in another project", () => {
    const map = desiredParents([ref("c", "missing"), ref("d", "e", "p1"), ref("e", null, "p2")]);
    expect(map.get("L-c")).toBeNull();
    expect(map.get("L-d")).toBeNull();
  });

  it("leaves looping chains top-level", () => {
    const map = desiredParents([ref("a", "b"), ref("b", "a"), ref("c", "a")]);
    expect(map.get("L-a")).toBeNull();
    expect(map.get("L-b")).toBeNull();
    expect(map.get("L-c")).toBeNull();
  });
});

describe("checklist merge (limit raised to 100, 2026-12-02)", () => {
  const local = [
    { id: "a", title: "Entwurf", done: false },
    { id: "b", title: "Korrektur", done: true },
  ];

  it("appends missing items, takes the source's done state and keeps items added by hand", () => {
    const plan = mergeChecklist([...local, { id: "c", title: "Eigener Punkt", done: false }], [{ title: "entwurf ", done: true }, { title: "Korrektur", done: true }, { title: "Druck", done: false }], MAX_SUBTASKS);
    expect(plan).toEqual({ add: [{ title: "Druck", done: false }], setDone: [{ id: "a", done: true }], overflow: [] });
  });

  it("returns what does not fit as overflow, without duplicates", () => {
    const plan = mergeChecklist(local, [{ title: "X", done: false }, { title: "Y", done: true }, { title: "X", done: false }], 3);
    expect(plan.add).toEqual([{ title: "X", done: false }]);
    expect(plan.overflow).toEqual([{ title: "Y", done: true }]);
  });

  it("folds the overflow below the description and cuts to the limit", () => {
    expect(foldChecklist("Text", [{ title: "Y", done: true }], "ClickUp")).toBe("Text\n\n**Weitere Checklisten-Punkte (aus ClickUp):**\n- [x] Y");
    expect(foldChecklist("  ", [], "ClickUp")).toBeNull();
    expect(foldChecklist("d".repeat(MAX_DESCRIPTION), [{ title: "Y", done: false }], "ClickUp")).toHaveLength(MAX_DESCRIPTION);
  });

  it("keeps up to MAX_SUBTASKS items in the checklist of a new ticket", () => {
    const items = Array.from({ length: MAX_SUBTASKS + 1 }, (_, i) => ({ name: `P${i}`, done: false }));
    const f = ticketFields(task({ checklists: [{ name: "C", items }] }), "ClickUp")!;
    expect(f.checklist).toHaveLength(MAX_SUBTASKS);
    expect(f.items).toHaveLength(MAX_SUBTASKS + 1);
    expect(f.description).toContain(`- [ ] P${MAX_SUBTASKS}`);
  });
});

describe("isResponsibleField (ADR 024)", () => {
  it("matches the people field „Verantwortlicher“ and nothing else", () => {
    expect(isResponsibleField({ name: "Verantwortlicher", type: "users" })).toBe(true);
    expect(isResponsibleField({ name: " verantwortlich Grafik", type: "users" })).toBe(true);
    expect(isResponsibleField({ name: "Responsible", type: "users" })).toBe(true);
    expect(isResponsibleField({ name: "Verantwortlicher", type: "short_text" })).toBe(false);
    expect(isResponsibleField({ name: "Kunde", type: "users" })).toBe(false);
  });
});
