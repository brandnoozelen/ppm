// Custom fields (ADR 017) against Postgres: definitions, spaces, values, options, workspace scope.
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, getTicket, updateTicket } = await import("@/db/queries/tickets");
const { createField, deleteField, FieldError, fieldValuesByName, listFields, listFieldsWithCounts, ticketFieldTexts, updateField } = await import("@/db/queries/custom-fields");
const { MAX_CUSTOM_FIELDS } = await import("@/lib/limits");
const { exportWorkspace } = await import("@/db/queries/export");

const run = `f${Date.now().toString(36)}`;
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
  return { actor: { userId, workspaceId: ws!.id }, p1: p1.id, p2: p2.id };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof FieldError ? e.code : (e as Error).message;
  }
};

let a: Awaited<ReturnType<typeof workspace>>;
let b: Awaited<ReturnType<typeof workspace>>;

beforeAll(async () => {
  a = await workspace("fa");
  b = await workspace("fb");
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, cleanup.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

describe("custom fields", () => {
  it("a dropdown for every space: value set, shown in the ticket, logged, cleared", async () => {
    const monat = await createField(a.actor.workspaceId, { name: "Monat", type: "select", options: [{ name: "Januar" }, { name: "Februar" }, { name: "März" }], spaceIds: null });
    expect(monat.options.map((o) => o.name)).toEqual(["Januar", "Februar", "März"]);
    const t = await createTicket(a.actor, { projectId: a.p2, title: "Box März" });
    const maerz = monat.options[2]!.id;
    const row = await updateTicket(a.actor, t.id, { fields: { [monat.id]: maerz } });
    expect(row.fields).toEqual({ [monat.id]: maerz });
    expect(await ticketFieldTexts(a.actor.workspaceId, t.id, a.p2)).toEqual([{ name: "Monat", value: "März" }]);
    const log = await db.select().from(schema.activity).where(eq(schema.activity.ticketId, t.id));
    expect(log.find((l) => l.type === "field")?.payload).toMatchObject({ field: "Monat", to: "März" });
    expect((await updateTicket(a.actor, t.id, { fields: { [monat.id]: null } })).fields).toEqual({});
    expect(await code(updateTicket(a.actor, t.id, { fields: { [monat.id]: "nicht-da" } }))).toBe("unknown_option");
  });

  it("names are unique ignoring case, per workspace; limits hold", async () => {
    expect(await code(createField(a.actor.workspaceId, { name: " monat ", type: "text", spaceIds: null }))).toBe("name_taken");
    expect(await code(createField(b.actor.workspaceId, { name: "Monat", type: "text", spaceIds: null }))).toBe("ok");
    expect(MAX_CUSTOM_FIELDS).toBe(300);
  });

  it("a field limited to one space is refused in another; spaces of other workspaces are refused", async () => {
    const uvp = await createField(a.actor.workspaceId, { name: "UVP", type: "number", config: { unit: "€", decimals: 2 }, spaceIds: [a.p1] });
    const inBox = await createTicket(a.actor, { projectId: a.p1, title: "Chips" });
    const inIt = await createTicket(a.actor, { projectId: a.p2, title: "Laptop" });
    expect((await updateTicket(a.actor, inBox.id, { fields: { [uvp.id]: "3,49" } })).fields[uvp.id]).toBe(3.49);
    expect(await ticketFieldTexts(a.actor.workspaceId, inBox.id, a.p1)).toContainEqual({ name: "UVP", value: "3,49 €" });
    expect(await code(updateTicket(a.actor, inIt.id, { fields: { [uvp.id]: 1 } }))).toBe("field_not_in_space");
    expect(await code(createField(a.actor.workspaceId, { name: "Fremd", type: "text", spaceIds: [b.p1] }))).toBe("invalid_space");
    expect(await code(createField(a.actor.workspaceId, { name: "Leer", type: "text", spaceIds: [] }))).toBe("invalid_space");
    // Another workspace cannot write the field at all.
    const foreign = await createTicket(b.actor, { projectId: b.p1, title: "fremd" });
    expect(await code(updateTicket(b.actor, foreign.id, { fields: { [uvp.id]: 1 } }))).toBe("not_found");
  });

  it("labels (multi-select) keep option order; removing an option strips it from every task", async () => {
    const produkt = await createField(a.actor.workspaceId, { name: "Produkt", type: "multi_select", options: [{ name: "Chips" }, { name: "Saft" }, { name: "Riegel" }], spaceIds: null });
    const [chips, saft, riegel] = produkt.options.map((o) => o.id) as [string, string, string];
    const t = await createTicket(a.actor, { projectId: a.p1, title: "Box" });
    expect((await updateTicket(a.actor, t.id, { fields: { [produkt.id]: [riegel, chips, chips] } })).fields[produkt.id]).toEqual([chips, riegel]);
    const t2 = await createTicket(a.actor, { projectId: a.p1, title: "Nur Riegel" });
    await updateTicket(a.actor, t2.id, { fields: { [produkt.id]: [riegel] } });

    // Rename Saft, drop Riegel.
    const next = await updateField(a.actor.workspaceId, produkt.id, { options: [{ id: chips, name: "Chips" }, { id: saft, name: "Saft & Co" }] });
    expect(next.options.map((o) => o.name)).toEqual(["Chips", "Saft & Co"]);
    expect((await getTicket(a.actor.workspaceId, t.id))!.fields[produkt.id]).toEqual([chips]);
    expect((await getTicket(a.actor.workspaceId, t2.id))!.fields[produkt.id]).toBeUndefined();
  });

  it("people must be active members; checkbox false clears", async () => {
    const people = await createField(a.actor.workspaceId, { name: "Ansprechpartner", type: "people", spaceIds: null });
    const check = await createField(a.actor.workspaceId, { name: "Bio-Zertifizierung", type: "checkbox", spaceIds: null });
    const t = await createTicket(a.actor, { projectId: a.p1, title: "P" });
    expect(await code(updateTicket(a.actor, t.id, { fields: { [people.id]: [b.actor.userId] } }))).toBe("invalid_person");
    expect((await updateTicket(a.actor, t.id, { fields: { [people.id]: [a.actor.userId], [check.id]: true } })).fields).toMatchObject({ [people.id]: [a.actor.userId], [check.id]: true });
    expect((await updateTicket(a.actor, t.id, { fields: { [check.id]: false } })).fields[check.id]).toBeUndefined();
  });

  it("values by name (MCP, API): field and option names, people resolved by the caller", async () => {
    const t = await createTicket(a.actor, { projectId: a.p1, title: "Per Name" });
    const raw = await fieldValuesByName(a.actor.workspaceId, a.p1, { monat: "februar", Produkt: "Chips, Saft & Co", UVP: 2 }, async () => a.actor.userId);
    const row = await updateTicket(a.actor, t.id, { fields: raw });
    const texts = await ticketFieldTexts(a.actor.workspaceId, t.id, a.p1);
    expect(texts).toEqual(expect.arrayContaining([{ name: "Monat", value: "Februar" }, { name: "Produkt", value: "Chips, Saft & Co" }, { name: "UVP", value: "2,00 €" }]));
    expect(Object.keys(row.fields)).toHaveLength(3);
    expect(await code(fieldValuesByName(a.actor.workspaceId, a.p1, { Monat: "Dreizehnter" }, async () => ""))).toBe("unknown_option");
    expect(await code(fieldValuesByName(a.actor.workspaceId, a.p2, { UVP: 1 }, async () => ""))).toBe("field_not_in_space");
  });

  it("the JSON export carries definitions and readable values", async () => {
    const data = await exportWorkspace(a.actor.workspaceId);
    expect(data.custom_fields.find((f) => f.name === "UVP")).toMatchObject({ type: "number", spaces: ["BOX"], config: { unit: "€", decimals: 2 } });
    const tickets = data.projects.flatMap((p) => p.tickets);
    expect(tickets.find((t) => t.title === "Per Name")?.fields).toMatchObject({ Monat: "Februar", UVP: "2,00 €" });
  });

  it("deleting a field deletes its values; counts per field", async () => {
    const f = await createField(a.actor.workspaceId, { name: "Anmerkung", type: "text", spaceIds: null });
    const t = await createTicket(a.actor, { projectId: a.p1, title: "A" });
    await updateTicket(a.actor, t.id, { fields: { [f.id]: "Bitte bis Freitag" } });
    expect((await listFieldsWithCounts(a.actor.workspaceId)).find((x) => x.id === f.id)?.values).toBe(1);
    await deleteField(a.actor.workspaceId, f.id);
    expect((await getTicket(a.actor.workspaceId, t.id))!.fields[f.id]).toBeUndefined();
    expect((await listFields(a.actor.workspaceId)).some((x) => x.id === f.id)).toBe(false);
    expect(await code(deleteField(b.actor.workspaceId, (await listFields(a.actor.workspaceId))[0]!.id))).toBe("not_found");
  });
});
