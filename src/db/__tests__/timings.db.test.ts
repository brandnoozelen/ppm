// Timings and folder templates (ADR 022) against Postgres: a key date sets the due date by the rule,
// moving the key date moves only the tasks still on their rule ("mitverschieben"), deleting it keeps
// the tasks; a template folder is copied with lists, hierarchy, people, tags, fields, checklist and
// timing, with the dates people chose. Fixture data is invented.
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, getTicket, updateTicket, deleteTicket, shiftTimingFollowers, TicketError } = await import("@/db/queries/tickets");
const lists = await import("@/db/queries/lists");
const { createField, setTicketFieldValues } = await import("@/db/queries/custom-fields");
const { createSubtask } = await import("@/db/queries/ticket-parts");
const tpl = await import("@/db/queries/templates");

const run = `tm${Date.now().toString(36)}`;
const ids = { users: [] as string[], workspaces: [] as string[] };
let ws = "";
let userId = "";
let other = "";
const s: Record<string, string> = {};
const actor = () => ({ userId, workspaceId: ws });

async function space(name: string, key: string) {
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws, name, key, color: "#FF6B5B", sort: `a${key}` }));
  return project.id;
}

beforeAll(async () => {
  userId = `${run}-u`;
  other = `${run}-m`;
  await db.insert(schema.user).values([
    { id: userId, name: "Vivi Vorlage", email: `vivi@${run}.de` },
    { id: other, name: "Mia Manager", email: `mia@${run}.de` },
  ]);
  const [w] = await db.insert(schema.workspace).values({ name: "Firma", domain: `${run}.de`, slug: run }).returning();
  ws = w!.id;
  ids.users.push(userId, other);
  ids.workspaces.push(ws);
  await db.insert(schema.membership).values([
    { workspaceId: ws, userId, role: "owner" },
    { workspaceId: ws, userId: other, role: "member" },
  ]);
  s.boxes = await space("brandnooz Boxen 2026", "BB");
  s.other = await space("Themen Boxen 2026", "TB");
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, ids.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, ids.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, ids.users));
});

describe("timing", () => {
  it("a key date sets the due date by the rule; moving it asks, and only tasks on their rule follow", async () => {
    const folder = await lists.createSpaceFolder(ws, s.boxes!, "brandnooz Box Juli 2026");
    const timings = await lists.createTaskList(ws, { projectId: s.boxes!, folderId: folder.id, name: "Timings" });
    const work = await lists.createTaskList(ws, { projectId: s.boxes!, folderId: folder.id, name: "Vermarktung" });
    const hv = await createTicket(actor(), { projectId: s.boxes!, listId: timings.id, title: "Hauptversand", dueDate: "2026-07-15" });
    const a = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, title: "Shooting: Unboxing" });
    const b = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, title: "Offene Box Grafiken" });

    // Wed 15.07. + 2 = Fri 17.07.; + 3 would be a Saturday → Friday as well.
    expect((await updateTicket(actor(), a.id, { timingAnchorId: hv.id, timingRule: "2 Tage nach HV" })).dueDate).toBe("2026-07-17");
    expect((await updateTicket(actor(), b.id, { timingAnchorId: hv.id, timingRule: "3 Tage nach HV" })).dueDate).toBe("2026-07-17");
    // A date set in the same patch wins over the rule; a rule people cannot compute leaves the date.
    const c = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, title: "Rechnung", dueDate: "2026-08-03" });
    expect((await updateTicket(actor(), c.id, { timingAnchorId: hv.id, timingRule: "2. Woche des Folgemonats" })).dueDate).toBe("2026-08-03");

    // Not itself, not a task that hangs on it, not from another space.
    await expect(updateTicket(actor(), hv.id, { timingAnchorId: hv.id })).rejects.toMatchObject({ code: "invalid_timing" });
    await expect(updateTicket(actor(), hv.id, { timingAnchorId: a.id })).rejects.toBeInstanceOf(TicketError);
    const foreign = await createTicket(actor(), { projectId: s.other!, title: "Fremd" });
    await expect(updateTicket(actor(), a.id, { timingAnchorId: foreign.id })).rejects.toMatchObject({ code: "invalid_timing" });

    // B is moved by hand – it no longer follows.
    await updateTicket(actor(), b.id, { dueDate: "2026-07-20" });
    const moved = await updateTicket(actor(), hv.id, { dueDate: "2026-07-22" });
    expect(moved.timingFollowers).toBe(3);
    expect(await shiftTimingFollowers(actor(), hv.id, "2026-07-15")).toBe(1);
    expect((await getTicket(ws, a.id))!.dueDate).toBe("2026-07-24");
    expect((await getTicket(ws, b.id))!.dueDate).toBe("2026-07-20");
    expect((await getTicket(ws, c.id))!.dueDate).toBe("2026-08-03");
    // Twice is harmless.
    expect(await shiftTimingFollowers(actor(), hv.id, "2026-07-15")).toBe(0);

    const log = await db.select({ type: schema.activity.type, payload: schema.activity.payload }).from(schema.activity).where(eq(schema.activity.ticketId, a.id));
    expect(log.map((l) => l.type)).toEqual(expect.arrayContaining(["timing", "due"]));
    expect(log.some((l) => l.type === "due" && (l.payload as { timing?: string }).timing === "Hauptversand")).toBe(true);

    // Deleting the key date keeps the tasks with their dates and rules.
    await deleteTicket(actor(), hv.id);
    expect(await getTicket(ws, a.id)).toMatchObject({ timingAnchorId: null, timingRule: "2 Tage nach HV", dueDate: "2026-07-24" });
  });
});

describe("folder templates", () => {
  it("copies a template folder with the chosen tasks and dates into a new folder", async () => {
    const folder = await lists.createSpaceFolder(ws, s.boxes!, "NEU: brandnooz Box 2026 Vorlage");
    const timings = await lists.createTaskList(ws, { projectId: s.boxes!, folderId: folder.id, name: "Timings" });
    const work = await lists.createTaskList(ws, { projectId: s.boxes!, folderId: folder.id, name: "Content & Shop Set-up" });
    const hv = await createTicket(actor(), { projectId: s.boxes!, listId: timings.id, title: "Hauptversand" });
    const druck = await createTicket(actor(), { projectId: s.boxes!, listId: timings.id, title: "Magazin Druck" });
    const parent = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, title: "Box-Grafiken & Shooting", assigneeId: other, extraAssigneeIds: [userId], priority: 3 });
    const child = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, type: "subtask", parentId: parent.id, title: "Fotoboxen organisieren" });
    const skip = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, title: "Nicht-Abonnenten Flyer" });
    const skipChild = await createTicket(actor(), { projectId: s.boxes!, listId: work.id, type: "subtask", parentId: skip.id, title: "Flyer drucken" });
    await updateTicket(actor(), parent.id, { timingAnchorId: druck.id, timingRule: "2 Tage vor Magazin Druck" });
    await updateTicket(actor(), child.id, { timingAnchorId: hv.id, timingRule: "Fr nach HV" });
    const [tag] = await db.insert(schema.label).values({ workspaceId: ws, name: "Box", color: "#FF6B5B" }).returning();
    await updateTicket(actor(), parent.id, { labelIds: [tag!.id] });
    // A field limited to the template's space comes along into the other space.
    const monat = await createField(ws, { name: "Monat", type: "select", options: [{ name: "Juli" }], spaceIds: [s.boxes!] });
    await db.transaction((tx) => setTicketFieldValues(tx, actor(), { id: parent.id, projectId: s.boxes! }, { [monat.id]: monat.options[0]!.id }));
    await createSubtask(actor(), parent.id, "Moodboard");

    await expect(tpl.templateContent(ws, folder.id)).rejects.toMatchObject({ code: "not_template" });
    await tpl.setFolderTemplate(ws, folder.id, true);
    const content = await tpl.templateContent(ws, folder.id);
    expect(content.lists.map((l) => l.name)).toEqual(["Timings", "Content & Shop Set-up"]);
    // Parents come right before their children.
    const order = content.tasks.map((t) => t.title);
    expect(order.indexOf("Fotoboxen organisieren")).toBe(order.indexOf("Box-Grafiken & Shooting") + 1);

    const result = await tpl.createFolderFromTemplate(actor(), {
      templateId: folder.id,
      projectId: s.other!,
      name: "brandnooz Box Januar 2027",
      tasks: { [hv.id]: "2027-01-13", [druck.id]: "2026-12-18", [parent.id]: "2026-12-16", [child.id]: "2027-01-15", [skipChild.id]: "2027-01-01" },
    });
    // The flyer was left out, so its subtask stays out too.
    expect(result.created).toBe(4);

    const structure = await lists.listStructure(ws, s.other!);
    expect(structure.folders).toEqual([expect.objectContaining({ name: "brandnooz Box Januar 2027", isTemplate: false })]);
    expect(structure.lists.map((l) => l.name)).toEqual(["Timings", "Content & Shop Set-up"]);
    const copied = await db.select().from(schema.ticket).where(and(eq(schema.ticket.workspaceId, ws), eq(schema.ticket.projectId, s.other!), inArray(schema.ticket.listId, structure.lists.map((l) => l.id))));
    const by = new Map(copied.map((t) => [t.title, t]));
    expect([...by.keys()].sort()).toEqual(["Box-Grafiken & Shooting", "Fotoboxen organisieren", "Hauptversand", "Magazin Druck"]);
    const p = (await getTicket(ws, by.get("Box-Grafiken & Shooting")!.id))!;
    expect(p).toMatchObject({ dueDate: "2026-12-16", assigneeId: other, extraAssigneeIds: [userId], priority: 3, labelIds: [tag!.id], timingAnchorId: by.get("Magazin Druck")!.id, timingRule: "2 Tage vor Magazin Druck", subtaskTotal: 1, subtaskDone: 0 });
    expect(p.fields[monat.id]).toBe(monat.options[0]!.id);
    expect((await getTicket(ws, by.get("Fotoboxen organisieren")!.id))).toMatchObject({ type: "subtask", parentId: p.id, timingAnchorId: by.get("Hauptversand")!.id, dueDate: "2027-01-15" });
    const [space] = await db.select().from(schema.customFieldSpace).where(and(eq(schema.customFieldSpace.fieldId, monat.id), eq(schema.customFieldSpace.projectId, s.other!)));
    expect(space).toBeDefined();
    const created = await db.select({ payload: schema.activity.payload }).from(schema.activity).where(and(eq(schema.activity.ticketId, p.id), eq(schema.activity.type, "created")));
    expect(created[0]!.payload).toMatchObject({ template: "NEU: brandnooz Box 2026 Vorlage" });
    // The template itself is unchanged.
    expect((await getTicket(ws, parent.id))!.dueDate).toBeNull();
  });
});
