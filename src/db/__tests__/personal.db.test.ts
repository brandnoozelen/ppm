// Personal lists (ADR 023) against Postgres: only the owner sees the private space and its tasks –
// an admin of the same workspace finds nothing anywhere (space page, lists, search, "Meine
// Aufgaben", dashboard, sidebar, export, change log, MCP, ClickUp API) and cannot write to it.
// Fixture data is invented.
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults, findProjectByKey, listProjectsWithTickets, listProjectsBasic } = await import("@/db/queries/projects");
const { createTicket, updateTicket, deleteTicket, listTickets, listMyTasks, TicketError } = await import("@/db/queries/tickets");
const { ensurePersonalList, personalListKey } = await import("@/db/queries/personal");
const { canSeeTicket } = await import("@/db/queries/privacy");
const parts = await import("@/db/queries/ticket-parts");
const { searchTickets } = await import("@/db/queries/search");
const { getDashboard } = await import("@/db/queries/dashboard");
const { getExplorer } = await import("@/db/queries/explorer");
const { exportWorkspace } = await import("@/db/queries/export");
const { listChanges } = await import("@/db/queries/change-log");
const lists = await import("@/db/queries/lists");
const compat = await import("@/db/queries/clickup-compat");
const mcp = await import("@/mcp/data");

const run = `pl${Date.now().toString(36)}`;
const ids = { users: [] as string[], workspaces: [] as string[] };
let ws = "";
const owner = `${run}-o`;
const admin = `${run}-a`;
let key = "";
let projectId = "";
let sharedId = "";
const as = (userId: string) => ({ userId, workspaceId: ws });

beforeAll(async () => {
  await db.insert(schema.user).values([
    { id: owner, name: "Finja Fokus", email: `finja@${run}.de` },
    { id: admin, name: "Anton Admin", email: `anton@${run}.de` },
  ]);
  const [w] = await db.insert(schema.workspace).values({ name: "Firma", domain: `${run}.de`, slug: run }).returning();
  ws = w!.id;
  ids.users.push(owner, admin);
  ids.workspaces.push(ws);
  await db.insert(schema.membership).values([
    { workspaceId: ws, userId: admin, role: "owner" },
    { workspaceId: ws, userId: owner, role: "member" },
  ]);
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws, name: "Marketing", key: "MKT", color: "#FF6B5B", sort: "a1" }));
  sharedId = project.id;
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, ids.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, ids.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, ids.users));
});

describe("personal list", () => {
  it("is made once per person and only its owner can work in it", async () => {
    expect(await personalListKey(ws, owner)).toBeNull();
    key = await ensurePersonalList(ws, owner, "Persönliche Liste");
    expect(await ensurePersonalList(ws, owner, "Persönliche Liste")).toBe(key);
    expect(await personalListKey(ws, owner)).toBe(key);
    const p = (await findProjectByKey(ws, key, owner))!;
    projectId = p.id;
    expect(p).toMatchObject({ name: "Persönliche Liste", ownerUserId: owner });

    // Only the owner can be responsible.
    await expect(createTicket(as(owner), { projectId, title: "Remind Kashyap", assigneeId: admin })).rejects.toMatchObject({ code: "invalid_assignee" });
    const t = await createTicket(as(owner), { projectId, title: "Geschenk-Abos: Preise anpassen?", assigneeId: owner, dueDate: "2020-01-02" });
    await expect(updateTicket(as(owner), t.id, { extraAssigneeIds: [admin] })).rejects.toMatchObject({ code: "invalid_assignee" });
    // A mention reaches nobody.
    await parts.createComment(as(owner), t.id, `Frag @[Anton Admin](${admin})`);
    expect(await db.select().from(schema.notification).where(eq(schema.notification.userId, admin))).toEqual([]);
    // No folders or lists inside.
    await expect(lists.createTaskList(ws, { projectId, folderId: null, name: "Privat" })).rejects.toMatchObject({ code: "not_found" });

    // The owner sees it everywhere it belongs to them.
    expect((await createTicket(as(owner), { projectId, title: "Ohne Person" })).assigneeId).toBe(owner);
    expect((await listTickets(ws, projectId, owner)).map((x) => x.id)).toContain(t.id);
    expect((await searchTickets(ws, owner, "Geschenk")).map((h) => h.id)).toEqual([t.id]);
    expect((await listMyTasks(ws, owner, owner)).map((m) => m.id)).toContain(t.id);
    expect((await mcp.findTicketByKey(ws, owner, `${key}-${t.number}`)).id).toBe(t.id);
  });

  it("does not exist for anyone else – not even an admin", async () => {
    const [t] = await db.select().from(schema.ticket).where(eq(schema.ticket.projectId, projectId));
    const shared = await createTicket(as(admin), { projectId: sharedId, title: "Geschenk-Abos im Shop", dueDate: "2020-01-02" });
    const keyOf = `${key}-${t!.number}`;

    // Reads
    expect(await findProjectByKey(ws, key, admin)).toBeNull();
    expect(await listTickets(ws, projectId, admin)).toEqual([]);
    expect(await canSeeTicket(db, ws, admin, t!.id)).toBe(false);
    expect((await searchTickets(ws, admin, "Geschenk")).map((h) => h.id)).toEqual([shared.id]);
    expect(await searchTickets(ws, admin, keyOf)).toEqual([]);
    expect((await listMyTasks(ws, owner, admin)).map((m) => m.id)).not.toContain(t!.id);
    expect((await getExplorer(ws, admin)).projects.map((p) => p.id)).toEqual([sharedId]);
    expect((await getExplorer(ws, owner)).projects.map((p) => p.id)).toEqual([sharedId]);
    expect((await listProjectsWithTickets(ws)).map((p) => p.id)).toEqual([sharedId]);
    expect((await listProjectsBasic(ws)).map((p) => p.id)).toEqual([sharedId]);
    const dash = await getDashboard(ws, { today: "2026-11-24" });
    expect(dash.health.map((h) => h.projectId)).toEqual([sharedId]);
    expect(dash.overdue.map((o) => o.id)).toEqual([shared.id]);
    expect(dash.workload.find((w) => w.userId === owner)!.open).toBe(0);
    const exported = await exportWorkspace(ws);
    expect(JSON.stringify(exported)).not.toContain("Preise anpassen");
    expect(JSON.stringify((await listChanges(ws)).rows)).not.toContain("Preise anpassen");
    await expect(mcp.findTicketByKey(ws, admin, keyOf)).rejects.toBeInstanceOf(mcp.ToolInputError);
    await expect(mcp.findProject(ws, admin, key)).rejects.toThrow(/Vorhanden: MKT\./);
    expect((await mcp.searchForTool(ws, admin, { query: "Geschenk", limit: 10, offset: 0 })).total).toBe(1);

    // ClickUp-compatible API: not even for the owner's own token.
    const ctx = (await compat.compatContext(ws, owner))!;
    expect((await compat.listSpaces(ctx)).map((s) => s.id)).toEqual([sharedId]);
    expect(await compat.resolveId(ctx, "space", projectId)).toBeNull();

    // Writes
    await expect(updateTicket(as(admin), t!.id, { title: "Übernommen" })).rejects.toBeInstanceOf(TicketError);
    await expect(createTicket(as(admin), { projectId, title: "Untergeschoben" })).rejects.toMatchObject({ code: "not_found" });
    await expect(parts.createComment(as(admin), t!.id, "Hallo")).rejects.toMatchObject({ code: "not_found" });
    await expect(parts.createSubtask(as(admin), t!.id, "Auch")).rejects.toMatchObject({ code: "not_found" });
    expect(await deleteTicket(as(admin), t!.id)).toBeNull();
    const [still] = await db.select({ title: schema.ticket.title }).from(schema.ticket).where(eq(schema.ticket.id, t!.id));
    expect(still!.title).toBe("Geschenk-Abos: Preise anpassen?");
  });
});
