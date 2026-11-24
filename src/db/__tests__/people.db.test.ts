// Further people and start date on tickets (ADR 009) against Postgres: app rules and the
// second line of defence in the database (trigger 0020, check ticket_start_not_after_due).
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, listMyTasks, updateTicket, TicketError } = await import("@/db/queries/tickets");
const { MAX_EXTRA_ASSIGNEES } = await import("@/lib/limits");

const run = `p${Date.now().toString(36)}`;
const cleanup = { users: [] as string[], workspaces: [] as string[] };

let ws: string;
let projectId: string;
let owner: string;
const people: string[] = [];
let outsider: string;

async function addUser(label: string, workspaceId: string | null) {
  const id = `${run}-${label}`;
  await db.insert(schema.user).values({ id, name: `User ${label}`, email: `${id}@${run}.de` });
  cleanup.users.push(id);
  if (workspaceId) await db.insert(schema.membership).values({ workspaceId, userId: id, role: "member" });
  return id;
}

beforeAll(async () => {
  const [w] = await db.insert(schema.workspace).values({ name: "people", domain: `people-${run}.de`, slug: `people-${run}` }).returning();
  ws = w!.id;
  cleanup.workspaces.push(ws);
  owner = await addUser("owner", null);
  await db.insert(schema.membership).values({ workspaceId: ws, userId: owner, role: "owner" });
  for (let i = 0; i < MAX_EXTRA_ASSIGNEES + 2; i++) people.push(await addUser(`m${i}`, ws));
  outsider = await addUser("outsider", null);
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws, name: "P", key: "PPL", color: "#FF6B5B", sort: "a0" }));
  projectId = project.id;
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, cleanup.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

const actor = () => ({ userId: owner, workspaceId: ws });
const code = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof TicketError ? e.code : String(e)));

describe("further people", () => {
  it("creates a ticket with further people, without the main assignee and duplicates", async () => {
    const t = await createTicket(actor(), { projectId, title: "Shared", assigneeId: people[0], extraAssigneeIds: [people[1]!, people[0]!, people[1]!, people[2]!] });
    expect(t.assigneeId).toBe(people[0]);
    expect(t.extraAssigneeIds).toEqual([people[1], people[2]]);
    const notified = await db.select({ userId: schema.notification.userId }).from(schema.notification).where(eq(schema.notification.ticketId, t.id));
    expect(notified.map((n) => n.userId).sort()).toEqual([people[0], people[1], people[2]].sort());
  });

  it("rejects non-members and more than the limit", async () => {
    expect(await code(createTicket(actor(), { projectId, title: "x", extraAssigneeIds: [outsider] }))).toBe("invalid_assignee");
    expect(await code(createTicket(actor(), { projectId, title: "x", extraAssigneeIds: people.slice(0, MAX_EXTRA_ASSIGNEES + 1) }))).toBe("too_many_assignees");
  });

  it("replaces the list, logs it, and a new main assignee leaves the list", async () => {
    const t = await createTicket(actor(), { projectId, title: "Swap", assigneeId: people[0], extraAssigneeIds: [people[1]!] });
    const a = await updateTicket(actor(), t.id, { extraAssigneeIds: [people[1]!, people[2]!] });
    expect(a.extraAssigneeIds).toEqual([people[1], people[2]]);
    const b = await updateTicket(actor(), t.id, { assigneeId: people[2]! });
    expect(b.assigneeId).toBe(people[2]);
    expect(b.extraAssigneeIds).toEqual([people[1]]);
    // Swap in one patch: the old main assignee becomes a further person.
    const c = await updateTicket(actor(), t.id, { assigneeId: people[1]!, extraAssigneeIds: [people[2]!] });
    expect(c.assigneeId).toBe(people[1]);
    expect(c.extraAssigneeIds).toEqual([people[2]]);
    const log = await db.select({ type: schema.activity.type }).from(schema.activity).where(eq(schema.activity.ticketId, t.id));
    expect(log.map((l) => l.type)).toContain("assignees");
  });

  it("shows shared tickets in My Tasks of the further people", async () => {
    const t = await createTicket(actor(), { projectId, title: "Mine too", assigneeId: people[3], extraAssigneeIds: [people[4]!] });
    expect((await listMyTasks(ws, people[4]!, people[4]!)).map((m) => m.id)).toContain(t.id);
  });

  it("database: limit, never the main assignee, and the trigger cleans up", async () => {
    const t = await createTicket(actor(), { projectId, title: "Raw", assigneeId: people[0] });
    const insert = (userId: string) => db.insert(schema.ticketAssignee).values({ ticketId: t.id, workspaceId: ws, userId });
    await expect(insert(people[0]!)).rejects.toThrow();
    for (const id of people.slice(1, 1 + MAX_EXTRA_ASSIGNEES)) await insert(id);
    await expect(insert(people[1 + MAX_EXTRA_ASSIGNEES]!)).rejects.toThrow();
    await db.update(schema.ticket).set({ assigneeId: people[1] }).where(eq(schema.ticket.id, t.id));
    const rest = await db.select({ userId: schema.ticketAssignee.userId }).from(schema.ticketAssignee).where(eq(schema.ticketAssignee.ticketId, t.id));
    expect(rest.map((r) => r.userId)).not.toContain(people[1]);
  });
});

describe("start date", () => {
  it("stores, logs and checks the start against the due day", async () => {
    const t = await createTicket(actor(), { projectId, title: "Dated", startDate: "2026-03-02", dueDate: "2026-03-05" });
    expect(t.startDate).toBe("2026-03-02");
    expect(await code(updateTicket(actor(), t.id, { dueDate: "2026-03-01" }))).toBe("start_after_due");
    expect(await code(createTicket(actor(), { projectId, title: "x", startDate: "2026-03-06", dueDate: "2026-03-05" }))).toBe("start_after_due");
    const moved = await updateTicket(actor(), t.id, { startDate: "2026-03-01", dueDate: "2026-03-01" });
    expect([moved.startDate, moved.dueDate]).toEqual(["2026-03-01", "2026-03-01"]);
    const log = await db.select({ type: schema.activity.type }).from(schema.activity).where(eq(schema.activity.ticketId, t.id));
    expect(log.map((l) => l.type)).toContain("start");
    await expect(db.execute(sql`update ticket set start_at = '2026-04-01' where id = ${t.id}`)).rejects.toThrow();
  });
});
