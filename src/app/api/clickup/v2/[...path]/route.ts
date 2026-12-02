import { projectOwner } from "@/db/queries/privacy";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { authenticateApiToken } from "@/db/queries/api-tokens";
import {
  compatContext,
  foldersOfSpace,
  isTeam,
  listInfo,
  listSpaces,
  listsOfFolder,
  localPriority,
  personById,
  publicIds,
  resolveId,
  spaceStatuses,
  taskContext,
  taskJson,
  userJson,
  type CompatContext,
  type TaskContext,
} from "@/db/queries/clickup-compat";
import { ensureLabels } from "@/db/queries/labels";
import { createTicket, deleteTicket, getTicket, listTicketsInList, TicketError, updateTicket, type Actor, type TicketRow } from "@/db/queries/tickets";
import { FieldError } from "@/db/queries/custom-fields";
import { project, ticket, user } from "@/db/schema";
import { domainAllowed } from "@/lib/allowed-email";
import { readJson, tooManyRequests } from "@/lib/api";
import { bodyText, clickUpError, dayFromMs, fieldInput } from "@/lib/clickup-compat";
import { appliesTo, normalizeFieldValue, type FieldDef } from "@/lib/custom-fields";
import { MAX_TITLE } from "@/lib/limits";
import { rateLimit } from "@/lib/rate-limit";
import type { TicketPatch } from "@/lib/validation/ticket";

// ClickUp-compatible API v2 (ADR 020) for clients written against api.clickup.com – the B2B portal
// first. Base URL https://<host>/api/clickup/v2/, "Authorization: <PPM API token>" (as ClickUp's
// personal token, with or without "Bearer"). Only the endpoints such clients use; answers in
// ClickUp's shapes, errors as { err, ECODE }. Ids from ClickUp keep working after the move.

const REQUESTS_PER_MINUTE = 300;
const PAGE = 100;

type Params = { params: Promise<{ path: string[] }> };
type Caller = { ctx: CompatContext; actor: Actor };

async function caller(request: Request): Promise<Caller | Response> {
  const raw = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const token = raw ? await authenticateApiToken(raw) : null;
  if (!token) return clickUpError(401, "Token invalid", "OAUTH_025");
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, token.userId)).limit(1);
  // Company instance: a token of an address outside the domain list is dead too (ADR 019).
  if (!u || !domainAllowed(u.email)) return clickUpError(401, "Token invalid", "OAUTH_025");
  const limited = tooManyRequests(rateLimit(`clickup-api:${token.tokenId}`, REQUESTS_PER_MINUTE, 60_000));
  if (limited) return limited;
  const ctx = await compatContext(token.workspaceId, token.userId);
  if (!ctx) return clickUpError(401, "Token invalid", "OAUTH_025");
  return { ctx, actor: { userId: token.userId, workspaceId: token.workspaceId, via: "api" } };
}

const ok = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "no-store" } });
const notFound = (what: string) => clickUpError(404, `${what} not found`, "ITEM_013");
const bad = (err: string, code = "INPUT_001") => clickUpError(400, err, code);

function ticketProblem(e: unknown): Response {
  if (e instanceof TicketError) return bad(`Invalid input: ${e.code}`, `INPUT_${e.code.toUpperCase()}`);
  if (e instanceof FieldError) return bad(`Invalid field value: ${e.code}`, `FIELD_${e.code.toUpperCase()}`);
  throw e;
}

/** Task by id: ClickUp id, PPM id or the task key ("MKT-12", ClickUp's custom task id). Never from a personal list (ADR 023). */
async function findTask(ctx: CompatContext, id: string): Promise<TicketRow | null> {
  const row = await findAnyTask(ctx, id);
  return row && (await projectOwner(db, ctx.workspaceId, row.projectId)) === null ? row : null;
}

async function findAnyTask(ctx: CompatContext, id: string): Promise<TicketRow | null> {
  const key = /^([A-Z][A-Z0-9]{1,9})-(\d{1,9})$/.exec(id);
  if (key) {
    const [row] = await db
      .select({ id: ticket.id })
      .from(ticket)
      .innerJoin(project, eq(project.id, ticket.projectId))
      .where(and(eq(ticket.workspaceId, ctx.workspaceId), eq(project.key, key[1]!), eq(ticket.number, Number(key[2]))))
      .limit(1);
    return row ? getTicket(ctx.workspaceId, row.id) : null;
  }
  const local = await resolveId(ctx, "task", id);
  if (!local || !/^[0-9a-f-]{36}$/i.test(local)) return null;
  return getTicket(ctx.workspaceId, local);
}

/** Field by id (PPM id or the ClickUp field id from the import) or by name. */
async function findField(ctx: CompatContext, tc: TaskContext, id: string): Promise<FieldDef | null> {
  const local = await resolveId(ctx, "field", id);
  return tc.fields.find((f) => f.id === local) ?? tc.fields.find((f) => f.name.toLowerCase() === id.trim().toLowerCase()) ?? null;
}

/** Field values of a request: [{ id, value }] → checked local values (or an error response). */
async function fieldValues(ctx: CompatContext, tc: TaskContext, t: Pick<TicketRow, "projectId" | "fields">, items: Array<{ id?: unknown; value?: unknown }>): Promise<Record<string, unknown> | Response> {
  const out: Record<string, unknown> = {};
  for (const item of items) {
    const f = await findField(ctx, tc, String(item.id ?? ""));
    if (!f) return bad("Custom field not found", "FIELD_002");
    if (!appliesTo(f, t.projectId)) return bad("Custom field is not used in this space", "FIELD_033");
    const raw = fieldInput(f, item.value, (p) => personById(tc.people, p), t.fields[f.id]);
    const checked = normalizeFieldValue(f, raw);
    if ("problem" in checked) return bad(`Invalid value for ${f.name}: ${checked.problem}`, "FIELD_011");
    out[f.id] = checked.value;
  }
  return out;
}

/** Status by name in the task's space (ClickUp clients send the name). */
async function statusId(ctx: CompatContext, projectId: string, name: unknown): Promise<string | null | undefined> {
  if (name === undefined || name === null || name === "") return undefined;
  const wanted = String(name).trim().toLowerCase();
  return (await spaceStatuses(ctx.workspaceId, projectId)).find((s) => s.name.toLowerCase() === wanted)?.id ?? null;
}

async function tagIds(ctx: CompatContext, tags: unknown): Promise<string[] | undefined> {
  if (!Array.isArray(tags)) return undefined;
  const names = tags.map((t) => String(typeof t === "object" && t ? (t as { name?: unknown }).name : t).trim()).filter(Boolean).slice(0, 20);
  if (!names.length) return [];
  const map = await ensureLabels(db, ctx.workspaceId, names);
  return [...new Set(names.map((n) => map.get(n.toLowerCase())).filter((x): x is string => Boolean(x)))];
}

const asObject = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

async function handle(method: string, request: Request, path: string[]): Promise<Response> {
  const who = await caller(request);
  if (who instanceof Response) return who;
  const { ctx, actor } = who;
  const url = new URL(request.url);
  const [a, id, b, c] = path;
  const route = `${method} ${a ?? ""}${id !== undefined ? "/:id" : ""}${b ? `/${b}` : ""}${c !== undefined ? "/:id" : ""}`;

  switch (route) {
    case "GET team": {
      const people = await taskContext(ctx).then((tc) => tc.people);
      return ok({ teams: [{ id: ctx.teamId, name: ctx.name, color: ctx.color, avatar: null, members: people.map((p) => ({ user: { ...userJson(p), role: 3 } })) }] });
    }
    case "GET team/:id/space": {
      if (!isTeam(ctx, id!)) return clickUpError(401, "Team not authorized", "OAUTH_027");
      return ok({ spaces: await listSpaces(ctx) });
    }
    case "GET space/:id": {
      const local = await resolveId(ctx, "space", id!);
      const pub = local ? (await publicIds(ctx, "space", [local])).get(local) : null;
      const found = pub ? (await listSpaces(ctx)).find((sp) => sp.id === pub) : null;
      return found ? ok(found) : notFound("Space");
    }
    case "GET space/:id/folder": {
      const local = await resolveId(ctx, "space", id!);
      const data = local ? await foldersOfSpace(ctx, local) : null;
      return data ? ok({ folders: data.folders }) : notFound("Space");
    }
    case "GET space/:id/list": {
      const local = await resolveId(ctx, "space", id!);
      const data = local ? await foldersOfSpace(ctx, local) : null;
      return data ? ok({ lists: data.loose }) : notFound("Space");
    }
    case "GET folder/:id": {
      const local = await resolveId(ctx, "folder", id!);
      const folder = local ? await listsOfFolder(ctx, local) : null;
      return folder ? ok(folder) : notFound("Folder");
    }
    case "GET folder/:id/list": {
      const local = await resolveId(ctx, "folder", id!);
      const folder = local ? await listsOfFolder(ctx, local) : null;
      return folder ? ok({ lists: folder.lists }) : notFound("Folder");
    }
    case "GET list/:id": {
      const local = await resolveId(ctx, "list", id!);
      const info = local ? await listInfo(ctx, local) : null;
      if (!info) return notFound("List");
      const data = await foldersOfSpace(ctx, info.projectId);
      const all = [...(data?.folders.flatMap((f) => f.lists) ?? []), ...(data?.loose ?? [])];
      const pub = (await publicIds(ctx, "list", [info.id])).get(info.id);
      const found = all.find((l) => l.id === pub);
      return found ? ok(found) : notFound("List");
    }
    case "GET list/:id/field": {
      const local = await resolveId(ctx, "list", id!);
      const info = local ? await listInfo(ctx, local) : null;
      if (!info) return notFound("List");
      const tc = await taskContext(ctx);
      const sample = await taskJson(ctx, tc, { id: "", projectId: info.projectId, number: 0, type: "task", parentId: null, title: "", description: null, statusId: "", listId: info.id, priority: 0, assigneeId: null, extraAssigneeIds: [], createdBy: null, responsibleIds: [], groupIds: [], extraListIds: [], startDate: null, dueDate: null, dueTime: null, sort: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null, labelIds: [], subtaskTotal: 0, subtaskDone: 0, commentCount: 0, attachmentCount: 0, fields: {}, timingAnchorId: null, timingRule: null, timingFollowers: 0 });
      return ok({ fields: sample.custom_fields });
    }
    case "GET list/:id/task": {
      const local = await resolveId(ctx, "list", id!);
      const info = local ? await listInfo(ctx, local) : null;
      if (!info) return notFound("List");
      const page = Math.max(0, Math.min(10_000, Number(url.searchParams.get("page") ?? 0) || 0));
      const rows = await listTicketsInList(ctx.workspaceId, info.id, null, {
        topLevelOnly: url.searchParams.get("subtasks") !== "true",
        openOnly: url.searchParams.get("include_closed") !== "true",
        limit: PAGE + 1,
        offset: page * PAGE,
      });
      const tc = await taskContext(ctx);
      const tasks = [];
      for (const t of rows.slice(0, PAGE)) tasks.push(await taskJson(ctx, tc, t));
      return ok({ tasks, last_page: rows.length <= PAGE });
    }
    case "POST list/:id/task": {
      const local = await resolveId(ctx, "list", id!);
      const info = local ? await listInfo(ctx, local) : null;
      if (!info) return notFound("List");
      const body = asObject(await readJson(request));
      if (!body) return bad("Body must be a JSON object");
      const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
      if (!name || name.length > MAX_TITLE) return bad("Task name invalid", "INPUT_005");
      const tc = await taskContext(ctx);
      const st = await statusId(ctx, info.projectId, body.status);
      if (st === null) return bad("Status not found", "CRTSK_001");
      const priority = body.priority === undefined ? undefined : localPriority(body.priority);
      if (priority === null) return bad("Priority invalid", "INPUT_004");
      const due = dayFromMs(body.due_date);
      const start = dayFromMs(body.start_date);
      if (due === "bad" || start === "bad") return bad("Date invalid", "INPUT_006");
      const people = (Array.isArray(body.assignees) ? body.assignees : []).map((p) => personById(tc.people, p)).filter((p): p is string => Boolean(p));
      // A ClickUp subtask hangs under its parent; one level here (a sub-subtask goes under the top task).
      let parentId: string | null = null;
      if (body.parent !== undefined && body.parent !== null) {
        const parent = await findTask(ctx, String(body.parent));
        if (!parent || parent.projectId !== info.projectId) return bad("Parent task not found", "INPUT_007");
        parentId = parent.type === "subtask" ? parent.parentId : parent.id;
      }
      // Field values are checked before anything is written.
      let fields: Record<string, unknown> | undefined;
      if (Array.isArray(body.custom_fields) && body.custom_fields.length) {
        const values = await fieldValues(ctx, tc, { projectId: info.projectId, fields: {} }, body.custom_fields as Array<{ id?: unknown; value?: unknown }>);
        if (values instanceof Response) return values;
        fields = values;
      }
      const labels = await tagIds(ctx, body.tags);
      try {
        let row = await createTicket(actor, {
          projectId: info.projectId,
          listId: info.id,
          title: name,
          statusId: st,
          priority,
          assigneeId: people[0] ?? null,
          extraAssigneeIds: [...new Set(people.slice(1))],
          dueDate: due ?? null,
          startDate: start ?? null,
          type: parentId ? "subtask" : "task",
          parentId,
        });
        const patch: TicketPatch = {};
        const text = bodyText(body);
        if (text !== undefined && text.trim()) patch.description = text;
        if (labels?.length) patch.labelIds = labels;
        if (fields) patch.fields = fields as TicketPatch["fields"];
        if (Object.keys(patch).length) row = await updateTicket(actor, row.id, patch);
        return ok(await taskJson(ctx, tc, row));
      } catch (e) {
        return ticketProblem(e);
      }
    }
    case "GET task/:id": {
      const t = await findTask(ctx, id!);
      return t ? ok(await taskJson(ctx, await taskContext(ctx), t)) : notFound("Task");
    }
    case "PUT task/:id": {
      const t = await findTask(ctx, id!);
      if (!t) return notFound("Task");
      const body = asObject(await readJson(request));
      if (!body) return bad("Body must be a JSON object");
      const tc = await taskContext(ctx);
      const patch: TicketPatch = {};
      if (body.name !== undefined) {
        const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
        if (!name || name.length > MAX_TITLE) return bad("Task name invalid", "INPUT_005");
        patch.title = name;
      }
      const text = bodyText(body);
      if (text !== undefined) patch.description = text.trim() ? text : null;
      const st = await statusId(ctx, t.projectId, body.status);
      if (st === null) return bad("Status not found", "CRTSK_001");
      if (st) patch.statusId = st;
      if (body.priority !== undefined) {
        const p = localPriority(body.priority);
        if (p === null) return bad("Priority invalid", "INPUT_004");
        patch.priority = p;
      }
      const due = dayFromMs(body.due_date);
      const start = dayFromMs(body.start_date);
      if (due === "bad" || start === "bad") return bad("Date invalid", "INPUT_006");
      if (due !== undefined) patch.dueDate = due;
      if (start !== undefined) patch.startDate = start;
      const assignees = asObject(body.assignees);
      if (assignees) {
        const ids = (v: unknown) => (Array.isArray(v) ? v.map((p) => personById(tc.people, p)).filter((p): p is string => Boolean(p)) : []);
        const rem = ids(assignees.rem);
        const now = [t.assigneeId, ...t.extraAssigneeIds].filter((x): x is string => Boolean(x) && !rem.includes(x!));
        const next = [...new Set([...now, ...ids(assignees.add)])];
        patch.assigneeId = next[0] ?? null;
        patch.extraAssigneeIds = next.slice(1);
      }
      if (!Object.keys(patch).length) return ok(await taskJson(ctx, tc, t));
      try {
        return ok(await taskJson(ctx, tc, await updateTicket(actor, t.id, patch)));
      } catch (e) {
        return ticketProblem(e);
      }
    }
    case "DELETE task/:id": {
      const t = await findTask(ctx, id!);
      if (!t) return notFound("Task");
      await deleteTicket(actor, t.id);
      return ok({});
    }
    case "POST task/:id/field/:id":
    case "DELETE task/:id/field/:id": {
      const t = await findTask(ctx, id!);
      if (!t) return notFound("Task");
      const body = method === "POST" ? asObject(await readJson(request)) : { value: null };
      if (!body || !("value" in body)) return bad("Value is required", "FIELD_010");
      const tc = await taskContext(ctx);
      const values = await fieldValues(ctx, tc, t, [{ id: c, value: body.value }]);
      if (values instanceof Response) return values;
      try {
        await updateTicket(actor, t.id, { fields: values as TicketPatch["fields"] });
        return ok({});
      } catch (e) {
        return ticketProblem(e);
      }
    }
    default:
      return clickUpError(404, "Route not found", "APP_001");
  }
}

export async function GET(request: Request, { params }: Params) {
  return handle("GET", request, (await params).path);
}
export async function POST(request: Request, { params }: Params) {
  return handle("POST", request, (await params).path);
}
export async function PUT(request: Request, { params }: Params) {
  return handle("PUT", request, (await params).path);
}
export async function DELETE(request: Request, { params }: Params) {
  return handle("DELETE", request, (await params).path);
}
