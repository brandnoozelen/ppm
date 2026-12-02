// Folders and lists inside a space (ADR 018) against Postgres: create, rename, delete (contents
// stay in the space), tasks in lists, subtasks follow, limits and workspace scope.
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, getTicket, mergeTickets, moveTicketToProject, updateTicket, TicketError } = await import("@/db/queries/tickets");
const parts = await import("@/db/queries/ticket-parts");
const lists = await import("@/db/queries/lists");
const { MAX_LISTS_PER_SPACE, MAX_SUBTASKS } = await import("@/lib/limits");

const run = `l${Date.now().toString(36)}`;
const cleanup = { users: [] as string[], workspaces: [] as string[] };

async function workspace(label: string) {
  const userId = `${run}-${label}`;
  await db.insert(schema.user).values({ id: userId, name: `User ${label}`, email: `${userId}@${run}.de` });
  const [ws] = await db.insert(schema.workspace).values({ name: label, domain: `${label}-${run}.de`, slug: `${label}-${run}` }).returning();
  await db.insert(schema.membership).values({ workspaceId: ws!.id, userId, role: "owner" });
  cleanup.users.push(userId);
  cleanup.workspaces.push(ws!.id);
  const make = (key: string, sort: string) => db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws!.id, name: key, key, color: "#FF6B5B", sort }));
  const [{ project: p1 }, { project: p2 }] = [await make("BOX", "a0"), await make("IT", "a1")];
  return { actor: { userId, workspaceId: ws!.id }, ws: ws!.id, p1: p1.id, p2: p2.id };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof lists.ListError || e instanceof TicketError ? e.code : (e as Error).message;
  }
};

let a: Awaited<ReturnType<typeof workspace>>;
let b: Awaited<ReturnType<typeof workspace>>;

beforeAll(async () => {
  a = await workspace("la");
  b = await workspace("lb");
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, cleanup.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

describe("folders and lists", () => {
  it("a list in a folder holds tasks; subtasks follow their parent, also when it moves", async () => {
    const folder = await lists.createSpaceFolder(a.ws, a.p1, "  Boxen   2026 ");
    expect(folder.name).toBe("Boxen 2026");
    const maerz = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: folder.id, name: "März" });
    const april = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: folder.id, name: "April" });
    expect(april.sort > maerz.sort).toBe(true);

    const task = await createTicket(a.actor, { projectId: a.p1, title: "Box März", listId: maerz.id });
    expect(task.listId).toBe(maerz.id);
    const sub = await createTicket(a.actor, { projectId: a.p1, title: "Fotos", type: "subtask", parentId: task.id });
    expect(sub.listId).toBe(maerz.id);

    await updateTicket(a.actor, task.id, { listId: april.id });
    expect((await getTicket(a.ws, sub.id))!.listId).toBe(april.id);
    const log = await db.select().from(schema.activity).where(eq(schema.activity.ticketId, task.id));
    expect(log.find((l) => l.type === "list")?.payload).toEqual({ from: "März", to: "April" });

    expect((await lists.listStructure(a.ws, a.p1)).lists.map((l) => l.name)).toEqual(["März", "April"]);
  });

  it("a list of another space or workspace is refused", async () => {
    const it = await lists.createTaskList(a.ws, { projectId: a.p2, folderId: null, name: "Hardware" });
    expect(await code(createTicket(a.actor, { projectId: a.p1, title: "x", listId: it.id }))).toBe("invalid_list");
    const foreign = await lists.createTaskList(b.ws, { projectId: b.p1, folderId: null, name: "Fremd" });
    const t = await createTicket(a.actor, { projectId: a.p1, title: "y" });
    expect(await code(updateTicket(a.actor, t.id, { listId: foreign.id }))).toBe("invalid_list");
    // Folder of another space, space of another workspace.
    const otherFolder = await lists.createSpaceFolder(a.ws, a.p2, "IT-Ordner");
    expect(await code(lists.createTaskList(a.ws, { projectId: a.p1, folderId: otherFolder.id, name: "z" }))).toBe("invalid_folder");
    expect(await code(lists.createSpaceFolder(a.ws, b.p1, "z"))).toBe("not_found");
    expect(await code(lists.renameTaskList(a.ws, foreign.id, "meins"))).toBe("not_found");
    expect(await code(lists.deleteTaskList(a.ws, foreign.id))).toBe("not_found");
    expect(await code(lists.createTaskList(a.ws, { projectId: a.p1, folderId: null, name: "   " }))).toBe("invalid_name");
  });

  it("deleting a folder keeps its lists, deleting a list keeps its tasks – directly in the space", async () => {
    const folder = await lists.createSpaceFolder(a.ws, a.p1, "Alt");
    const list = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: folder.id, name: "Archiv" });
    const t = await createTicket(a.actor, { projectId: a.p1, title: "Bleibt", listId: list.id });
    await lists.deleteSpaceFolder(a.ws, folder.id);
    const after = (await lists.listStructure(a.ws, a.p1)).lists.find((l) => l.id === list.id);
    expect(after).toMatchObject({ folderId: null, name: "Archiv" });
    await lists.deleteTaskList(a.ws, list.id);
    expect((await getTicket(a.ws, t.id))!.listId).toBeNull();
  });

  it("moving folders and lists (sidebar drag & drop): same space only, byte-wise sort order", async () => {
    const f1 = await lists.createSpaceFolder(a.ws, a.p1, "Eins");
    const f2 = await lists.createSpaceFolder(a.ws, a.p1, "Zwei");
    const other = await lists.createSpaceFolder(a.ws, a.p2, "Fremd");
    const list = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: null, name: "Wandert" });
    // "Z" < "a" byte-wise (COLLATE "C", migration 0036): Zwei goes first.
    await lists.moveSpaceFolder(a.ws, f2.id, "Zz");
    const folders = (await lists.listStructure(a.ws, a.p1)).folders.filter((f) => f.id === f1.id || f.id === f2.id).map((f) => f.name);
    expect(folders).toEqual(["Zwei", "Eins"]);
    await lists.moveTaskList(a.ws, list.id, f1.id, "a5");
    expect((await lists.listStructure(a.ws, a.p1)).lists.find((l) => l.id === list.id)).toMatchObject({ folderId: f1.id, sort: "a5" });
    expect(await code(lists.moveTaskList(a.ws, list.id, other.id, "a6"))).toBe("invalid_folder");
    expect(await code(lists.moveTaskList(b.ws, list.id, null, "a6"))).toBe("not_found");
    expect(await code(lists.moveSpaceFolder(b.ws, f1.id, "a6"))).toBe("not_found");
    expect(await code(lists.moveSpaceFolder(a.ws, f1.id, "x y"))).toBe("invalid_folder");
  });

  it("a task moves to another space with its subtasks: new numbers, status by name, timings cut", async () => {
    const inArbeit = async (projectId: string) => (await db.select().from(schema.status).where(eq(schema.status.projectId, projectId))).find((x) => x.name === "In Arbeit")!;
    const parent = await createTicket(a.actor, { projectId: a.p1, title: "Wandert", statusId: (await inArbeit(a.p1)).id });
    const child = await createTicket(a.actor, { projectId: a.p1, title: "Kind", type: "subtask", parentId: parent.id });
    const follower = await createTicket(a.actor, { projectId: a.p1, title: "Hängt dran" });
    await updateTicket(a.actor, follower.id, { timingAnchorId: parent.id, timingRule: "2 Tage davor" });
    const target = await lists.createTaskList(a.ws, { projectId: a.p2, folderId: null, name: "Ziel" });

    const moved = await moveTicketToProject(a.actor, parent.id, a.p2, target.id);
    expect(moved).toMatchObject({ projectId: a.p2, statusId: (await inArbeit(a.p2)).id, listId: target.id, parentId: null });
    const movedChild = (await getTicket(a.ws, child.id))!;
    expect(movedChild).toMatchObject({ projectId: a.p2, parentId: parent.id, listId: target.id });
    expect(movedChild.number).not.toBe(moved.number);
    expect((await getTicket(a.ws, follower.id))!.timingAnchorId).toBeNull();
    const [entry] = await db.select().from(schema.activity).where(and(eq(schema.activity.ticketId, parent.id), eq(schema.activity.type, "space")));
    expect(entry?.payload).toMatchObject({ from: `BOX-${parent.number}`, to: `IT-${moved.number}` });

    expect(await code(moveTicketToProject(a.actor, parent.id, a.p2))).toBe("same_space");
    expect(await code(moveTicketToProject(a.actor, parent.id, b.p1))).toBe("not_found");
    expect(await code(moveTicketToProject(b.actor, parent.id, b.p1))).toBe("not_found");
    // A subtask moved alone becomes a task there.
    const alone = await moveTicketToProject(a.actor, child.id, a.p1);
    expect(alone).toMatchObject({ projectId: a.p1, type: "task", parentId: null });
  });

  it("a due time needs a due date: clearing the date clears the time", async () => {
    const task = await createTicket(a.actor, { projectId: a.p1, title: "Mit Uhrzeit", dueDate: "2026-12-01" });
    expect((await updateTicket(a.actor, task.id, { dueTime: "14:30" })).dueTime).toBe("14:30");
    expect((await updateTicket(a.actor, task.id, { dueDate: "2026-12-02" })).dueTime).toBe("14:30");
    expect((await updateTicket(a.actor, task.id, { dueDate: null })).dueTime).toBeNull();
    expect((await updateTicket(a.actor, task.id, { dueTime: "09:00" })).dueTime).toBeNull();
  });

  it("a task in further lists of its space (Hinzufügen zu): counted there, never in another space", async () => {
    const l1 = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: null, name: "Eins" });
    const l2 = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: null, name: "Zwei" });
    const fremd = await lists.createTaskList(a.ws, { projectId: a.p2, folderId: null, name: "Fremd" });
    const task = await createTicket(a.actor, { projectId: a.p1, title: "Überall", listId: l1.id });
    expect((await updateTicket(a.actor, task.id, { extraListIds: [l2.id, l1.id] })).extraListIds).toEqual([l2.id]);
    expect((await lists.openCountsByList(a.ws)).get(l2.id)).toBeGreaterThanOrEqual(1);
    expect(await code(updateTicket(a.actor, task.id, { extraListIds: [fremd.id] }))).toBe("invalid_list");
    // Moving the task into the linked list drops the link.
    expect((await updateTicket(a.actor, task.id, { listId: l2.id })).extraListIds).toEqual([]);
  });

  it("merging moves comments, checklist, subtasks, tags and lists into the target and deletes the others", async () => {
    const l = await lists.createTaskList(a.ws, { projectId: a.p1, folderId: null, name: "Merge" });
    const target = await createTicket(a.actor, { projectId: a.p1, title: "Ziel" });
    const other = await createTicket(a.actor, { projectId: a.p1, title: "Quelle", listId: l.id });
    await updateTicket(a.actor, other.id, { description: "Text der Quelle" });
    await parts.createComment(a.actor, other.id, "Kommentar der Quelle");
    await parts.createSubtask(a.actor, other.id, "Punkt der Quelle");
    const child = await createTicket(a.actor, { projectId: a.p1, title: "Kind", type: "subtask", parentId: other.id });

    const merged = await mergeTickets(a.actor, target.id, [other.id]);
    expect(merged.description).toContain("Text der Quelle");
    expect(merged.extraListIds).toEqual([l.id]);
    expect(await getTicket(a.ws, other.id)).toBeNull();
    expect((await getTicket(a.ws, child.id))!.parentId).toBe(target.id);
    expect((await parts.listComments(a.ws, target.id)).map((c) => c.body)).toEqual(["Kommentar der Quelle"]);
    expect((await parts.listSubtasks(a.ws, target.id)).map((s) => s.title)).toEqual(["Punkt der Quelle"]);
    const [entry] = await db.select().from(schema.activity).where(and(eq(schema.activity.ticketId, target.id), eq(schema.activity.type, "merged")));
    expect(entry?.payload).toMatchObject({ from: [`BOX-${other.number}`] });

    const elsewhere = await createTicket(a.actor, { projectId: a.p2, title: "Anderer Space" });
    expect(await code(mergeTickets(a.actor, target.id, [elsewhere.id]))).toBe("same_space");
    expect(await code(mergeTickets(b.actor, target.id, [elsewhere.id]))).toBe("not_found");
    // Too many checklist items together: refused, nothing moved.
    const full = await createTicket(a.actor, { projectId: a.p1, title: "Voll" });
    for (let i = 0; i < MAX_SUBTASKS; i++) await parts.createSubtask(a.actor, full.id, `P${i}`);
    expect(await code(mergeTickets(a.actor, full.id, [target.id]))).toBe("merge_too_much");
    expect(await getTicket(a.ws, target.id)).not.toBeNull();
  });

  it("at most MAX_LISTS_PER_SPACE lists per space", async () => {
    expect(MAX_LISTS_PER_SPACE).toBe(500);
    const { lists: existing } = await lists.listStructure(b.ws, b.p2);
    await db.insert(schema.taskList).values(
      Array.from({ length: MAX_LISTS_PER_SPACE - existing.length }, (_, i) => ({ workspaceId: b.ws, projectId: b.p2, name: `L${i}`, sort: `a${String(i).padStart(4, "0")}` })),
    );
    expect(await code(lists.createTaskList(b.ws, { projectId: b.p2, folderId: null, name: "eine zu viel" }))).toBe("too_many_lists");
  });

  it("open tasks per list for the sidebar", async () => {
    const list = await lists.createTaskList(a.ws, { projectId: a.p2, folderId: null, name: "Zählen" });
    await createTicket(a.actor, { projectId: a.p2, title: "eins", listId: list.id });
    await createTicket(a.actor, { projectId: a.p2, title: "zwei", listId: list.id });
    expect((await lists.openCountsByList(a.ws)).get(list.id)).toBe(2);
  });
});
