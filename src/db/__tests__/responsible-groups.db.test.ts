// "Verantwortlich" and person groups (ADR 024) against Postgres: app rules and the second line of
// defence in the database (triggers in migration 0046).
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, listMyTasks, updateTicket, TicketError } = await import("@/db/queries/tickets");
const { createGroup, deleteGroup, ensureGroups, GroupError, listGroups, updateGroup } = await import("@/db/queries/groups");
const { MAX_EXTRA_RESPONSIBLES, MAX_GROUPS_PER_TICKET } = await import("@/lib/limits");

const run = `rg${Date.now().toString(36)}`;
const cleanup = { users: [] as string[], workspaces: [] as string[] };

let ws: string;
let otherWs: string;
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

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof TicketError || e instanceof GroupError ? e.code : String(e);
  }
};

beforeAll(async () => {
  const [w] = await db.insert(schema.workspace).values({ name: "rg", domain: `rg-${run}.de`, slug: `rg-${run}` }).returning();
  ws = w!.id;
  const [o] = await db.insert(schema.workspace).values({ name: "rg2", domain: `rg2-${run}.de`, slug: `rg2-${run}` }).returning();
  otherWs = o!.id;
  cleanup.workspaces.push(ws, otherWs);
  owner = await addUser("owner", null);
  await db.insert(schema.membership).values({ workspaceId: ws, userId: owner, role: "owner" });
  for (let i = 0; i < MAX_EXTRA_RESPONSIBLES + 2; i++) people.push(await addUser(`m${i}`, ws));
  outsider = await addUser("outsider", otherWs);
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws, name: "P", key: "RGP", color: "#FF6B5B", sort: "a0" }));
  projectId = project.id;
});

afterAll(async () => {
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

describe("Verantwortlich", () => {
  it("counts the creator, adds and removes further people, never the creator twice", async () => {
    const t = await createTicket({ userId: owner, workspaceId: ws }, { projectId, title: "Verantwortung" });
    expect(t.createdBy).toBe(owner);
    expect(t.responsibleIds).toEqual([]);
    // The creator in the list is dropped (always responsible anyway).
    const next = await updateTicket({ userId: people[0]!, workspaceId: ws }, t.id, { responsibleIds: [owner, people[1]!, people[2]!] });
    expect(next.responsibleIds).toEqual([people[1], people[2]]);
    expect(next.createdBy).toBe(owner);
    const fewer = await updateTicket({ userId: people[0]!, workspaceId: ws }, t.id, { responsibleIds: [people[2]!] });
    expect(fewer.responsibleIds).toEqual([people[2]]);
  });

  it("rejects people outside the workspace and more than the limit", async () => {
    const t = await createTicket({ userId: owner, workspaceId: ws }, { projectId, title: "Limit" });
    expect(await code(updateTicket({ userId: owner, workspaceId: ws }, t.id, { responsibleIds: [outsider] }))).toBe("invalid_responsible");
    expect(await code(updateTicket({ userId: owner, workspaceId: ws }, t.id, { responsibleIds: people.slice(0, MAX_EXTRA_RESPONSIBLES + 1) }))).toBe("too_many_responsibles");
    expect(await code(updateTicket({ userId: owner, workspaceId: ws }, t.id, { responsibleIds: people.slice(0, MAX_EXTRA_RESPONSIBLES) }))).toBe("ok");
  });

  it("database: rejects the creator and a tenth further person", async () => {
    const t = await createTicket({ userId: owner, workspaceId: ws }, { projectId, title: "Trigger" });
    await expect(db.insert(schema.ticketResponsible).values({ ticketId: t.id, workspaceId: ws, userId: owner })).rejects.toThrow();
    await db.insert(schema.ticketResponsible).values(people.slice(0, MAX_EXTRA_RESPONSIBLES).map((userId) => ({ ticketId: t.id, workspaceId: ws, userId })));
    await expect(db.insert(schema.ticketResponsible).values({ ticketId: t.id, workspaceId: ws, userId: people[MAX_EXTRA_RESPONSIBLES]! })).rejects.toThrow();
    // A creator set later (sync) leaves the further people.
    await db.update(schema.ticket).set({ createdBy: people[0]! }).where(eq(schema.ticket.id, t.id));
    const rows = await db.select({ userId: schema.ticketResponsible.userId }).from(schema.ticketResponsible).where(eq(schema.ticketResponsible.ticketId, t.id));
    expect(rows.map((r) => r.userId)).not.toContain(people[0]);
  });
});

describe("person groups", () => {
  it("creates groups with active members only and keeps names unique ignoring case", async () => {
    const g = await createGroup(ws, { name: "Grafik", memberIds: [people[3]!, people[4]!] });
    expect(g.memberIds.sort()).toEqual([people[3], people[4]].sort());
    expect(await code(createGroup(ws, { name: "grafik" }))).toBe("name_taken");
    expect(await code(createGroup(ws, { name: "Fremd", memberIds: [outsider] }))).toBe("invalid_member");
    await updateGroup(ws, g.id, { memberIds: [people[4]!] });
    expect((await listGroups(ws)).find((x) => x.id === g.id)!.memberIds).toEqual([people[4]]);
    // Another workspace never sees it.
    expect(await listGroups(otherWs)).toEqual([]);
    expect(await code(deleteGroup(otherWs, g.id))).toBe("not_found");
  });

  it("puts a group's tasks into every member's „Meine Aufgaben“", async () => {
    const g = await createGroup(ws, { name: "Texte", memberIds: [people[5]!] });
    const t = await createTicket({ userId: owner, workspaceId: ws }, { projectId, title: "Für die Gruppe" });
    expect((await listMyTasks(ws, people[5]!, people[5]!)).map((m) => m.id)).not.toContain(t.id);
    const next = await updateTicket({ userId: owner, workspaceId: ws }, t.id, { groupIds: [g.id] });
    expect(next.groupIds).toEqual([g.id]);
    expect((await listMyTasks(ws, people[5]!, people[5]!)).map((m) => m.id)).toContain(t.id);
    expect((await listMyTasks(ws, people[6]!, people[6]!)).map((m) => m.id)).not.toContain(t.id);
    // Deleting the group removes the assignment, the task stays.
    await deleteGroup(ws, g.id);
    expect((await listMyTasks(ws, people[5]!, people[5]!)).map((m) => m.id)).not.toContain(t.id);
  });

  it("rejects groups of another workspace and more than the limit per task", async () => {
    const t = await createTicket({ userId: owner, workspaceId: ws }, { projectId, title: "Gruppen-Limit" });
    const [foreign] = await db.insert(schema.userGroup).values({ workspaceId: otherWs, name: "Fremd", color: "#123456" }).returning();
    expect(await code(updateTicket({ userId: owner, workspaceId: ws }, t.id, { groupIds: [foreign!.id] }))).toBe("invalid_group");
    const groups = await Promise.all(Array.from({ length: MAX_GROUPS_PER_TICKET + 1 }, (_, i) => createGroup(ws, { name: `L${i}` })));
    expect(await code(updateTicket({ userId: owner, workspaceId: ws }, t.id, { groupIds: groups.map((g) => g.id) }))).toBe("too_many_groups");
    await updateTicket({ userId: owner, workspaceId: ws }, t.id, { groupIds: groups.slice(0, MAX_GROUPS_PER_TICKET).map((g) => g.id) });
    // Database: the sixth one is refused too.
    await expect(db.insert(schema.ticketGroupAssignee).values({ ticketId: t.id, workspaceId: ws, groupId: groups[MAX_GROUPS_PER_TICKET]!.id })).rejects.toThrow();
    // A group of another workspace cannot be linked even directly (composite key).
    await expect(db.insert(schema.ticketGroupAssignee).values({ ticketId: t.id, workspaceId: ws, groupId: foreign!.id })).rejects.toThrow();
  });

  it("ensureGroups (sync) finds groups by name and only adds members", async () => {
    const first = await ensureGroups(ws, [{ name: "Social", color: "#00AA00", memberIds: [people[7]!, outsider] }]);
    const id = first.get("social")!;
    expect((await listGroups(ws)).find((g) => g.id === id)!.memberIds).toEqual([people[7]]);
    const again = await ensureGroups(ws, [{ name: "SOCIAL", color: null, memberIds: [people[8]!] }]);
    expect(again.get("social")).toBe(id);
    expect((await listGroups(ws)).find((g) => g.id === id)!.memberIds.sort()).toEqual([people[7], people[8]].sort());
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.userGroup).where(eq(schema.userGroup.workspaceId, ws));
    expect(n).toBeGreaterThan(0);
  });
});
