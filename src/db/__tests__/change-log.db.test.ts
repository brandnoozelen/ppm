// Change log (ADR 019) against Postgres: task activity gets space, subject and name by trigger,
// structural changes, filters, keyset pages, retention and entries outliving tasks and people.
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, updateTicket } = await import("@/db/queries/tickets");
const log = await import("@/db/queries/change-log");
const { CHANGE_LOG_PAGE, CHANGE_LOG_RETENTION_DAYS } = await import("@/lib/limits");

const run = `c${Date.now().toString(36)}`;
const cleanup = { users: [] as string[], workspaces: [] as string[] };

async function workspace(label: string) {
  const userId = `${run}-${label}`;
  await db.insert(schema.user).values({ id: userId, name: `Lea ${label}`, email: `${userId}@${run}.de` });
  const [ws] = await db.insert(schema.workspace).values({ name: label, domain: `${label}-${run}.de`, slug: `${label}-${run}` }).returning();
  await db.insert(schema.membership).values({ workspaceId: ws!.id, userId, role: "owner" });
  cleanup.users.push(userId);
  cleanup.workspaces.push(ws!.id);
  const make = (key: string, sort: string) => db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws!.id, name: key === "BOX" ? "Boxen" : "IT", key, color: "#FF6B5B", sort }));
  const [{ project: p1 }, { project: p2 }] = [await make("BOX", "a0"), await make("IT", "a1")];
  return { actor: { userId, workspaceId: ws!.id }, ws: ws!.id, p1: p1.id, p2: p2.id };
}

let a: Awaited<ReturnType<typeof workspace>>;
let b: Awaited<ReturnType<typeof workspace>>;

beforeAll(async () => {
  a = await workspace("ca");
  b = await workspace("cb");
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, cleanup.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

describe("change log", () => {
  it("task changes carry space, task and person; they outlive the task and the account's name stays", async () => {
    const t = await createTicket(a.actor, { projectId: a.p1, title: "Box März" });
    await updateTicket(a.actor, t.id, { priority: 3 });
    const { rows } = await log.listChanges(a.ws, { projectId: a.p1 });
    expect(rows.filter((r) => r.ticketId === t.id).map((r) => r.type)).toEqual(["priority", "created"]);
    expect(rows[0]).toMatchObject({ entity: "task", projectId: a.p1, subject: `BOX-${t.number} · Box März`, actorName: "Lea ca", actorId: a.actor.userId });

    await db.delete(schema.ticket).where(eq(schema.ticket.id, t.id));
    const after = await log.listChanges(a.ws, { projectId: a.p1 });
    expect(after.rows.filter((r) => r.subject?.endsWith("Box März"))).toHaveLength(2);
    expect(after.rows[0]!.ticketId).toBeNull();
  });

  it("structural changes; filters by space, person and day; other workspaces never show", async () => {
    await log.logChange({ workspaceId: a.ws, actorId: a.actor.userId, entity: "status", projectId: a.p2, subject: "Review", type: "renamed", payload: { from: "Prüfung", to: "Review" } });
    await log.logChange({ workspaceId: b.ws, actorId: b.actor.userId, entity: "space", projectId: b.p1, subject: "Fremd", type: "created" });
    const it2 = await log.listChanges(a.ws, { projectId: a.p2 });
    expect(it2.rows.map((r) => r.subject)).toEqual(["Review"]);
    expect(it2.rows[0]).toMatchObject({ entity: "status", ticketId: null, actorName: "Lea ca" });
    expect((await log.listChanges(a.ws, { actorId: b.actor.userId })).rows).toEqual([]);
    expect((await log.listChanges(a.ws)).rows.some((r) => r.subject === "Fremd")).toBe(false);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
    expect((await log.listChanges(a.ws, { from: today, to: today })).rows.length).toBeGreaterThan(0);
    expect((await log.listChanges(a.ws, { to: "2020-01-01" })).rows).toEqual([]);
    expect(await log.changeActors(a.ws)).toEqual([{ id: a.actor.userId, name: "Lea ca" }]);
  });

  it("pages newest first without gaps or repeats", async () => {
    await db.insert(schema.activity).values(
      Array.from({ length: CHANGE_LOG_PAGE + 5 }, (_, i) => ({ workspaceId: b.ws, actorId: b.actor.userId, entity: "tag", subject: `T${i}`, type: "created", createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })),
    );
    const first = await log.listChanges(b.ws, { to: "2026-01-02" });
    expect(first.rows).toHaveLength(CHANGE_LOG_PAGE);
    const second = await log.listChanges(b.ws, { to: "2026-01-02", before: first.next! });
    expect(second.next).toBeNull();
    const all = [...first.rows, ...second.rows].map((r) => r.subject);
    expect(new Set(all).size).toBe(CHANGE_LOG_PAGE + 5);
    expect(all[0]).toBe(`T${CHANGE_LOG_PAGE + 4}`);
  });

  it("deletes entries older than 2 years", async () => {
    expect(CHANGE_LOG_RETENTION_DAYS).toBe(730);
    const old = new Date(Date.now() - (CHANGE_LOG_RETENTION_DAYS + 1) * 86_400_000);
    await db.insert(schema.activity).values({ workspaceId: a.ws, actorId: a.actor.userId, entity: "tag", subject: "uralt", type: "created", createdAt: old });
    expect(await log.deleteOldChanges()).toBeGreaterThanOrEqual(1);
    expect((await log.listChanges(a.ws)).rows.some((r) => r.subject === "uralt")).toBe(false);
    expect((await log.listChanges(a.ws)).rows.length).toBeGreaterThan(0);
  });

  it("diff lists only changed attributes", () => {
    expect(log.diff({ name: "A", color: "#111111", icon: null }, { name: "B", color: "#111111", icon: null }, ["name", "color", "icon"])).toEqual({ name: { from: "A", to: "B" } });
  });
});
