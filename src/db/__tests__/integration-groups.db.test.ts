// ClickUp sync of ADR 024 against Postgres with the fake API: creator, "Verantwortlicher" and user
// groups arrive; the one-off refresh brings them (and the checklist items beyond the old limit of
// 5) to tickets synced before, without touching what people edited here. Fixture data is invented.
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.INTEGRATION_SECRET ??= "db-test-integration-secret-0123456789abcdef";

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const q = await import("@/db/queries/integrations");
const { runSync } = await import("@/lib/integrations/engine");
const { listFields } = await import("@/db/queries/custom-fields");
const { listGroups } = await import("@/db/queries/groups");
const { listMyTasks } = await import("@/db/queries/tickets");
const { ClickUpConnector } = await import("@/lib/integrations/clickup/connector");
const { createFakeClickUp, sampleData } = await import("@/lib/integrations/clickup/fake");
const { RateLimiter } = await import("@/lib/integrations/rate-limiter");

const run = `g${Date.now().toString(36)}`;
const ids = { users: [] as string[], workspaces: [] as string[] };
const data = sampleData();
data.members[0]!.email = `person.a@${run}.example`;
data.members[1]!.email = `person.b@${run}.example`;
data.groups = [{ id: "grp-1", name: "Grafik", color: "#7b68ee", members: [102] }];
const kampagne = data.tasks.find((t) => t.id === "t-1")!;
kampagne.creator = 102;
kampagne.groups = ["grp-1"];
kampagne.customFields = [...(kampagne.customFields ?? []), { id: "cf-verantw", name: "Verantwortlicher", type: "users", value: [{ id: 101, username: "Person A", email: data.members[0]!.email }] }];
kampagne.checklist = Array.from({ length: 8 }, (_, i) => ({ name: `Punkt ${i + 1}`, resolved: i === 7 }));
const fake = createFakeClickUp(data);
const connector = () => new ClickUpConnector({ token: data.token, fetch: fake.fetch, limiter: new RateLimiter(10_000) });

let wsId: string;
let personA: string;
let personB: string;
let integrationId: string;

beforeAll(async () => {
  personA = `cu-a-${run}`;
  personB = `cu-b-${run}`;
  await db.insert(schema.user).values([
    { id: personA, name: "Person A", email: data.members[0]!.email },
    { id: personB, name: "Person B", email: data.members[1]!.email },
  ]);
  ids.users.push(personA, personB);
  const [ws] = await db.insert(schema.workspace).values({ name: "grp", domain: `${run}.example`, slug: `grp-${run}` }).returning();
  wsId = ws!.id;
  ids.workspaces.push(wsId);
  await db.insert(schema.membership).values([
    { workspaceId: wsId, userId: personA, role: "owner" },
    { workspaceId: wsId, userId: personB, role: "member" },
  ]);
  integrationId = await q.saveIntegrationToken({ workspaceId: wsId, userId: personA }, "clickup", data.token, { tokenHint: "pk_…1234" });
  await q.updateIntegrationConfig(wsId, integrationId, { accountId: "9001", accountName: "Beispiel GmbH", spaceIds: ["s-1"], listIds: [], step: "done", fallbackUserId: "" }, "active");
  await q.saveFieldMappings(wsId, integrationId, [
    { kind: "user", externalValue: "101", localValue: personA, meta: {} },
    { kind: "user", externalValue: "102", localValue: personB, meta: {} },
  ]);
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, ids.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, ids.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, ids.users));
});

async function kampagneTicket() {
  const [t] = await db.select().from(schema.ticket).where(and(eq(schema.ticket.workspaceId, wsId), eq(schema.ticket.title, "Kampagne planen")));
  return t!;
}
const responsiblesOf = async (ticketId: string) => (await db.select({ id: schema.ticketResponsible.userId }).from(schema.ticketResponsible).where(eq(schema.ticketResponsible.ticketId, ticketId))).map((r) => r.id);
const groupsOf = async (ticketId: string) => (await db.select({ id: schema.ticketGroupAssignee.groupId }).from(schema.ticketGroupAssignee).where(eq(schema.ticketGroupAssignee.ticketId, ticketId))).map((r) => r.id);
const checklistOf = async (ticketId: string) => db.select({ title: schema.subtask.title, done: schema.subtask.done }).from(schema.subtask).where(eq(schema.subtask.ticketId, ticketId)).orderBy(asc(schema.subtask.sort));

describe("ClickUp sync: Verantwortlich and groups (ADR 024)", () => {
  it("first run: creator, responsible people, group with members, whole checklist", async () => {
    const result = await runSync(integrationId, "initial", { connector: connector() });
    expect(result?.error).toBeNull();
    const t = await kampagneTicket();
    expect(t.createdBy).toBe(personB);
    expect(await responsiblesOf(t.id)).toEqual([personA]);
    const groups = await listGroups(wsId);
    expect(groups.map((g) => [g.name, g.memberIds])).toEqual([["Grafik", [personB]]]);
    expect(await groupsOf(t.id)).toEqual([groups[0]!.id]);
    // Person B sees the group's task under "Meine Aufgaben".
    expect((await listMyTasks(wsId, personB, personB)).map((m) => m.id)).toContain(t.id);
    expect(await checklistOf(t.id)).toHaveLength(8);
    expect(t.description ?? "").not.toContain("Weitere Checklisten-Punkte");
    // "Verantwortlicher" is no custom field; the others still are.
    const fields = (await listFields(wsId)).map((f) => f.name);
    expect(fields).not.toContain("Verantwortlicher");
    expect(fields).toContain("Ansprechpartner");
    const [integ] = await db.select({ config: schema.integration.config }).from(schema.integration).where(eq(schema.integration.id, integrationId));
    expect(integ!.config.responsibleFieldIds).toEqual(["cf-verantw"]);
  });

  it("one-off refresh: tickets from before get people and checklist, local edits stay", async () => {
    // State of a ticket imported before ADR 024: importer as creator, no people or groups, 5 items + folded text.
    const t = await kampagneTicket();
    await db.delete(schema.ticketResponsible).where(eq(schema.ticketResponsible.ticketId, t.id));
    await db.delete(schema.ticketGroupAssignee).where(eq(schema.ticketGroupAssignee.ticketId, t.id));
    await db.update(schema.ticket).set({ createdBy: personA, title: "Hier umbenannt", description: "Ziele **festlegen**\n\n**Weitere Checklisten-Punkte (aus ClickUp):**\n- [ ] Punkt 6\n- [ ] Punkt 7\n- [x] Punkt 8" }).where(eq(schema.ticket.id, t.id));
    const items = await db.select({ id: schema.subtask.id }).from(schema.subtask).where(eq(schema.subtask.ticketId, t.id)).orderBy(asc(schema.subtask.sort));
    await db.delete(schema.subtask).where(inArray(schema.subtask.id, items.slice(5).map((i) => i.id)));
    // Checked off here – the refresh must not undo it.
    await db.update(schema.subtask).set({ done: true }).where(eq(schema.subtask.id, items[0]!.id));

    // Without the flag an unchanged task stays untouched.
    await q.updateIntegrationConfig(wsId, integrationId, { fullResync: true });
    await runSync(integrationId, "manual", { connector: connector() });
    expect(await responsiblesOf(t.id)).toEqual([]);

    await q.updateIntegrationConfig(wsId, integrationId, { fullResync: true, refreshPeople: true });
    const result = await runSync(integrationId, "manual", { connector: connector() });
    expect(result?.error).toBeNull();
    const [after] = await db.select().from(schema.ticket).where(eq(schema.ticket.id, t.id));
    if (!after) throw new Error("ticket gone");
    expect(after.title).toBe("Hier umbenannt");
    expect(after.createdBy).toBe(personB);
    expect(after.description).toBe("Ziele **festlegen**");
    expect(await responsiblesOf(t.id)).toEqual([personA]);
    expect(await groupsOf(t.id)).toHaveLength(1);
    const list = await checklistOf(t.id);
    expect(list.map((i) => i.title)).toEqual(Array.from({ length: 8 }, (_, i) => `Punkt ${i + 1}`));
    expect(list[0]!.done).toBe(true);
    expect(list[7]!.done).toBe(true);
    // The flags are cleared after the run.
    const [integ] = await db.select({ config: schema.integration.config }).from(schema.integration).where(eq(schema.integration.id, integrationId));
    expect(integ!.config.refreshPeople).toBeUndefined();
    expect(integ!.config.fullResync).toBeUndefined();
  });
});
