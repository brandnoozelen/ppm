// ClickUp-compatible API (ADR 020) against Postgres, called like the B2B portal does
// ("Click-Up endpoints.pdf"): team/members, spaces → folder by box name → list by name → task by
// name, create/update/delete, read with custom_fields, set a field by id. Old ClickUp ids work.
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, getTicket } = await import("@/db/queries/tickets");
const lists = await import("@/db/queries/lists");
const { createField } = await import("@/db/queries/custom-fields");
const { createApiToken } = await import("@/db/queries/api-tokens");
const route = await import("@/app/api/clickup/v2/[...path]/route");

const run = `k${Date.now().toString(36)}`;
const ids = { users: [] as string[], workspaces: [] as string[] };
let token = "";
let ws = "";
let userId = "";
let other = "";
const s: Record<string, string> = {};

async function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, auth = token) {
  const url = `http://localhost/api/clickup/v2/${path}`;
  const request = new Request(url, { method, headers: { Authorization: auth, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await route[method](request, { params: Promise.resolve({ path: new URL(url).pathname.replace("/api/clickup/v2/", "").split("/") }) });
  return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

beforeAll(async () => {
  userId = `${run}-u`;
  await db.insert(schema.user).values({ id: userId, name: "B2B Cockpit", email: `${userId}@${run}.de` });
  other = `${run}-m`;
  await db.insert(schema.user).values({ id: other, name: "Mia Manager", email: `mia@${run}.de` });
  const [w] = await db.insert(schema.workspace).values({ name: "Firma", domain: `${run}.de`, slug: run }).returning();
  ws = w!.id;
  ids.users.push(userId, other);
  ids.workspaces.push(ws);
  await db.insert(schema.membership).values([
    { workspaceId: ws, userId, role: "owner" },
    { workspaceId: ws, userId: other, role: "member" },
  ]);
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws, name: "Themen Boxen 2026", key: "TB", color: "#FF6B5B", sort: "a0" }));
  s.space = project.id;
  s.folder = (await lists.createSpaceFolder(ws, project.id, "Mai Box")).id;
  s.list = (await lists.createTaskList(ws, { projectId: project.id, folderId: s.folder, name: "Hersteller" })).id;
  s.field = (await createField(ws, { name: "Monat", type: "select", options: [{ name: "April" }, { name: "Mai" }], spaceIds: null })).id;
  // An import from ClickUp happened: the old ids point to the new items.
  const [integ] = await db.insert(schema.integration).values({ workspaceId: ws, provider: "clickup", credentials: "", config: { accountId: "9006088617" } }).returning();
  const old = await createTicket({ userId, workspaceId: ws }, { projectId: project.id, listId: s.list, title: "Chips GmbH" });
  s.oldTask = old.id;
  await db.insert(schema.externalRef).values([
    { workspaceId: ws, integrationId: integ!.id, entityType: "folder", externalId: "90150001", localId: s.folder },
    { workspaceId: ws, integrationId: integ!.id, entityType: "list", externalId: "901500002", localId: s.list },
    { workspaceId: ws, integrationId: integ!.id, entityType: "task", externalId: "86c0ld1", localId: old.id },
    { workspaceId: ws, integrationId: integ!.id, entityType: "field", externalId: "f-clickup-monat", localId: s.field },
  ]);
  await db.insert(schema.fieldMapping).values({ workspaceId: ws, integrationId: integ!.id, kind: "user", externalValue: "4711", localValue: other });
  const created = await createApiToken(ws, userId, "B2B Portal", null);
  if ("error" in created) throw new Error("token");
  token = created.token;
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, ids.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, ids.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, ids.users));
});

describe("ClickUp-compatible API", () => {
  it("refuses unknown tokens and foreign teams like ClickUp", async () => {
    expect(await call("GET", "team", undefined, "pk_123_wrong")).toMatchObject({ status: 401, body: { ECODE: "OAUTH_025" } });
    expect((await call("GET", "team/123/space")).status).toBe(401);
    expect((await call("GET", "nonsense")).status).toBe(404);
  });

  it("finds folder, list and task the way the portal does, with old ClickUp ids", async () => {
    // FetchManagerIdService: member id by e-mail – the ClickUp user id where known.
    const team = (await call("GET", "team")).body;
    expect(team.teams[0].id).toBe("9006088617");
    const mia = team.teams[0].members.find((m: { user: { email: string } }) => m.user.email === `mia@${run}.de`);
    expect(mia.user.id).toBe(4711);

    // FetchFolderIdService: spaces of the team, folders of each space, name case-insensitive.
    const spaces = (await call("GET", "team/9006088617/space")).body.spaces;
    expect(spaces.map((x: { name: string }) => x.name)).toEqual(["Themen Boxen 2026"]);
    const folders = (await call("GET", `space/${spaces[0].id}/folder`)).body.folders;
    expect(folders[0]).toMatchObject({ id: "90150001", name: "Mai Box" });

    // FetchListIdInFolderService and FetchTaskIdInListService.
    const listsRes = (await call("GET", "folder/90150001/list")).body.lists;
    expect(listsRes[0]).toMatchObject({ id: "901500002", name: "Hersteller" });
    const tasks = (await call("GET", "list/901500002/task?subtasks=false")).body;
    expect(tasks.tasks.map((t: { id: string; name: string }) => [t.id, t.name])).toEqual([["86c0ld1", "Chips GmbH"]]);
    expect(tasks.last_page).toBe(true);
  });

  it("creates, reads, updates and deletes a task; custom fields by name → id → value", async () => {
    const created = await call("POST", "list/901500002/task", {
      name: "Saft AG",
      markdown_content: "Lieferung **Mai**",
      assignees: [4711],
      status: "in arbeit",
      priority: 2,
      due_date: Date.parse("2026-05-15T10:00:00Z"),
      tags: ["Neukunde"],
      custom_fields: [{ id: "f-clickup-monat", value: "Mai" }],
    });
    expect(created.status).toBe(200);
    const id = created.body.id as string;
    // A bad field value refuses the whole task – nothing is created.
    expect((await call("POST", "list/901500002/task", { name: "Kaputt", custom_fields: [{ id: "f-clickup-monat", value: "Dezember" }] })).status).toBe(400);
    expect((await call("GET", "list/901500002/task")).body.tasks.some((t: { name: string }) => t.name === "Kaputt")).toBe(false);
    expect(created.body).toMatchObject({ name: "Saft AG", status: { status: "In Arbeit", type: "custom" }, priority: { id: "2", priority: "high" }, list: { id: "901500002" }, folder: { id: "90150001" }, custom_id: "TB-2" });
    expect(created.body.assignees.map((a: { id: number }) => a.id)).toEqual([4711]);
    expect(created.body.tags.map((t: { name: string }) => t.name)).toEqual(["Neukunde"]);

    // CustomFieldsService: GET task → field by name → id and value (dropdown: orderindex, as in ClickUp).
    const read = (await call("GET", `task/${id}`)).body;
    const monat = read.custom_fields.find((f: { name: string }) => f.name === "Monat");
    expect(monat).toMatchObject({ id: s.field, type: "drop_down", value: 1 });
    expect(read.description).toBe("Lieferung **Mai**");
    expect(read.due_date).toBe(String(Date.parse("2026-05-15T00:00:00Z")));

    // SetCustomFieldService by the field id from the task; option by id, orderindex or name.
    expect((await call("POST", `task/${id}/field/${monat.id}`, { value: monat.type_config.options[0].id })).body).toEqual({});
    expect((await getTicket(ws, id))!.fields[s.field as string]).toBe(monat.type_config.options[0].id);
    expect((await call("POST", `task/${id}/field/${monat.id}`, { value: "Dezember" })).status).toBe(400);

    // TaskService#update_task: name, status, people { add, rem }.
    const updated = await call("PUT", `task/${id}`, { name: "Saft AG (neu)", status: "Erledigt", assignees: { add: [userId], rem: [4711] }, priority: null });
    expect(updated.body).toMatchObject({ name: "Saft AG (neu)", status: { type: "closed" }, priority: null });
    expect(updated.body.assignees.map((a: { username: string }) => a.username)).toEqual(["B2B Cockpit"]);
    expect((await call("PUT", `task/${id}`, { status: "gibt es nicht" })).body.ECODE).toBe("CRTSK_001");

    // Closed tasks are left out unless asked for, like ClickUp.
    expect((await call("GET", "list/901500002/task")).body.tasks).toHaveLength(1);
    expect((await call("GET", "list/901500002/task?include_closed=true")).body.tasks).toHaveLength(2);

    // TaskService#delete_task – the change log keeps the entry.
    expect((await call("DELETE", `task/${id}`)).body).toEqual({});
    expect(await getTicket(ws, id)).toBeNull();
    expect((await call("GET", `task/${id}`)).status).toBe(404);
    const log = await db.select().from(schema.activity).where(eq(schema.activity.workspaceId, ws));
    expect(log.some((l) => l.type === "deleted" && l.subject?.startsWith("TB-2"))).toBe(true);
  });

  it("old task id, PPM id and task key reach the same task; subtasks hang under their parent", async () => {
    for (const ref of ["86c0ld1", s.oldTask as string, "TB-1"]) expect((await call("GET", `task/${ref}`)).body.name).toBe("Chips GmbH");
    const sub = await call("POST", "list/901500002/task", { name: "Muster schicken", parent: "86c0ld1" });
    expect(sub.body.parent).toBe("86c0ld1");
    expect((await call("GET", "list/901500002/task?subtasks=true")).body.tasks).toHaveLength(2);
  });
});
