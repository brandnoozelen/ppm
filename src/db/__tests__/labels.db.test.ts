// Workspace-wide labels (ADR 010) against Postgres.
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, updateTicket } = await import("@/db/queries/tickets");
const { createLabel, deleteLabel, ensureLabels, listLabels, listLabelsWithCounts, updateLabel, LabelError } = await import("@/db/queries/labels");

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
  const [{ project: p1 }, { project: p2 }] = [await make("ONE", "a0"), await make("TWO", "a1")];
  return { actor: { userId, workspaceId: ws!.id }, p1: p1.id, p2: p2.id };
}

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

describe("workspace labels", () => {
  it("one label serves tickets of every project", async () => {
    const content = await createLabel(a.actor.workspaceId, { name: "Content", color: "#EF4444" });
    const t1 = await createTicket(a.actor, { projectId: a.p1, title: "eins" });
    const t2 = await createTicket(a.actor, { projectId: a.p2, title: "zwei" });
    expect((await updateTicket(a.actor, t1.id, { labelIds: [content.id] })).labelIds).toEqual([content.id]);
    expect((await updateTicket(a.actor, t2.id, { labelIds: [content.id] })).labelIds).toEqual([content.id]);
    const counted = await listLabelsWithCounts(a.actor.workspaceId);
    expect(counted.find((l) => l.id === content.id)?.tickets).toBe(2);
  });

  it("matches names ignoring case and spaces, per workspace", async () => {
    const again = await createLabel(a.actor.workspaceId, { name: "  content ", color: "#3B82F6" });
    const content = (await listLabels(a.actor.workspaceId)).find((l) => l.name === "Content")!;
    expect(again).toEqual(content);
    const ids = await ensureLabels(db, a.actor.workspaceId, ["CONTENT", "Neu", "neu"]);
    expect(ids.get("content")).toBe(content.id);
    expect(ids.get("neu")).toBeTruthy();
    const other = await createLabel(b.actor.workspaceId, { name: "Content", color: "#EF4444" });
    expect(other.id).not.toBe(content.id);
  });

  it("rename refuses a taken name, recolor works, delete removes it from tickets", async () => {
    const labels = await listLabels(a.actor.workspaceId);
    const content = labels.find((l) => l.name === "Content")!;
    const neu = labels.find((l) => l.name === "Neu")!;
    await expect(updateLabel(a.actor.workspaceId, neu.id, { name: "content" })).rejects.toBeInstanceOf(LabelError);
    expect(await updateLabel(a.actor.workspaceId, content.id, { name: "Inhalt", color: "#10B981" })).toMatchObject({ name: "Inhalt", color: "#10B981" });
    await expect(updateLabel(b.actor.workspaceId, content.id, { name: "fremd" })).rejects.toBeInstanceOf(LabelError);
    await expect(deleteLabel(b.actor.workspaceId, content.id)).rejects.toBeInstanceOf(LabelError);
    await deleteLabel(a.actor.workspaceId, content.id);
    const links = await db.select().from(schema.ticketLabel).where(eq(schema.ticketLabel.labelId, content.id));
    expect(links).toHaveLength(0);
  });

  it("a ticket cannot carry a label of another workspace", async () => {
    const foreign = await createLabel(b.actor.workspaceId, { name: "Fremd", color: "#EF4444" });
    const t = await createTicket(a.actor, { projectId: a.p1, title: "drei" });
    await expect(updateTicket(a.actor, t.id, { labelIds: [foreign.id] })).rejects.toThrow("invalid_label");
  });
});
