import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getDashboard, loadLevel } from "@/db/queries/dashboard";
import { getExplorer } from "@/db/queries/explorer";
import { createComment, createSubtask, listSubtasks, PartError, updateSubtask } from "@/db/queries/ticket-parts";
import { createTicket, TicketError, updateTicket, type Actor } from "@/db/queries/tickets";
import { FieldError, fieldValuesByName } from "@/db/queries/custom-fields";
import deFields from "@/lib/i18n/de/fields";
import { todayInBerlin } from "@/components/tickets/list-model";
import { MAX_COMMENT, MAX_DESCRIPTION, MAX_SUBTASKS, MAX_TITLE, MAX_EXTRA_ASSIGNEES } from "@/lib/limits";
import { TICKET_TYPES, type TicketType } from "@/lib/ticket-hierarchy";
import deHierarchy from "@/lib/i18n/de/hierarchy";
import deTickets from "@/lib/i18n/de/tickets";
import { findProject, findTicketByKey, listMembersForTool, parsePriority, resolveMember, resolveParent, resolveStatus, searchForTool, ticketDetail, ToolInputError } from "./data";

// inhouseticket MCP server (KONZEPT §4). Stateless: one server per request, bound to the token's
// user and workspace. Every write goes through the same data layer as the web app (limits,
// workspace scope, activity log with via = "mcp" → "via Claude" in the UI).

type Result = { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

const ok = (text: string, data: Record<string, unknown>): Result => ({ content: [{ type: "text", text }], structuredContent: data });

async function run(fn: () => Promise<Result>): Promise<Result> {
  try {
    return await fn();
  } catch (e) {
    const message =
      e instanceof ToolInputError ? e.message
      : e instanceof FieldError ? `${deFields.errors[e.code]}${e.field ? ` (${e.field})` : ""}`
      : e instanceof TicketError ? (({ not_found: "Nicht gefunden.", invalid_status: "Ungültiger Status.", invalid_assignee: "Diese Person ist kein aktives Mitglied.", invalid_label: "Ungültiges Tag.", project_archived: "Der Space ist archiviert." } as Partial<Record<string, string>>)[e.code] ?? deTickets.errors[e.code])
      : e instanceof PartError ? ({ not_found: "Nicht gefunden.", max_subtasks: `Höchstens ${MAX_SUBTASKS} Punkte pro Checkliste.`, max_attachments: "Zu viele Anhänge.", too_large: "Zu groß.", invalid_image: "Kein gültiges Bild.", type_not_allowed: "Dateityp nicht erlaubt.", disk_full: "Speicher voll.", forbidden: "Keine Berechtigung.", empty_comment: "Kommentar ist leer." } as const)[e.code]
      : null;
    if (message) return { content: [{ type: "text", text: `Fehler: ${message}` }], isError: true };
    console.error("mcp: tool failed", e instanceof Error ? e.message : e);
    return { content: [{ type: "text", text: "Fehler: Interner Fehler. Bitte später erneut versuchen." }], isError: true };
  }
}

const priorityInput = z
  .union([z.enum(["keine", "niedrig", "mittel", "hoch", "dringend", "none", "low", "medium", "high", "urgent"]), z.number().int().min(0).max(4)])
  .describe('Priorität: "dringend", "hoch", "mittel", "niedrig" oder "keine" (alternativ 4–0)');
const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Datum im Format YYYY-MM-DD");
const keyInput = z.string().min(3).max(25).describe('Aufgaben-ID, z. B. "MKT-12"');
const typeInput = z
  .enum(TICKET_TYPES)
  .describe('Aufgabentyp: "epic", "story", "task" (Aufgabe), "milestone" (Meilenstein) oder "subtask" (Unteraufgabe). Epic hat keine Eltern; Story/Aufgabe/Meilenstein optional ein Epic; Unteraufgabe braucht eine Story, Aufgabe oder einen Meilenstein.');
const parentInput = z
  .union([z.number().int().min(1), z.string().min(1).max(25)])
  .describe('Übergeordnete Aufgabe im selben Space: Aufgabennummer (z. B. 12) oder ID ("MKT-12")');
const fieldsInput = z
  .record(z.string().max(100), z.union([z.string().max(5000), z.number(), z.boolean(), z.array(z.string().max(200)).max(300), z.null()]))
  .describe('Benutzerdefinierte Felder nach Name, z. B. {"Monat": "März", "Produkt": ["Chips", "Saft"], "UVP": 3.49, "Beitragsdatum": "2026-03-01"}. Dropdown/Labels per Optionsname, Personen per E-Mail oder Name, null leert das Feld. Welche Felder es gibt, zeigt inhouseticket_get_ticket.');
const typeName = (type: TicketType) => deHierarchy.types[type];

function ticketLine(t: { key: string; type: TicketType; title: string; status: string; priority: string; assignee: string | null; due_date: string | null }) {
  return `- **${t.key}** [${typeName(t.type)}] ${t.title} — ${t.status}, ${t.priority}${t.assignee ? `, ${t.assignee}` : ""}${t.due_date ? `, fällig ${t.due_date}` : ""}`;
}

export function createMcpServer(actor: Actor & { via: "mcp" }) {
  const server = new McpServer({ name: "inhouseticket-mcp-server", version: "1.0.0" });
  const ws = actor.workspaceId;

  server.registerTool(
    "inhouseticket_list_projects",
    {
      title: "Spaces auflisten",
      description: "Listet alle aktiven Spaces (früher „Projekte“) des Workspaces mit Kürzel (für Aufgaben-IDs) und Anzahl offener Aufgaben.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      run(async () => {
        const { projects } = await getExplorer(ws, actor.userId);
        const list = projects.map((p) => ({ key: p.key, name: p.name, open_tickets: p.openCount }));
        const text = list.length ? list.map((p) => `- **${p.key}** ${p.name} (${p.open_tickets} offen)`).join("\n") : "Keine Spaces.";
        return ok(text, { projects: list });
      }),
  );

  server.registerTool(
    "inhouseticket_search_tickets",
    {
      title: "Aufgaben suchen",
      description:
        "Sucht Aufgaben im Workspace. Alle Filter optional und kombinierbar. Ohne include_done werden erledigte Aufgaben ausgelassen. Sortiert nach Fälligkeit, dann Priorität. Paginierung über limit/offset.",
      inputSchema: {
        query: z.string().max(200).optional().describe("Text in Titel oder Beschreibung"),
        project_key: z.string().max(10).optional().describe('Kürzel des Space, z. B. "MKT"'),
        status: z.string().max(50).optional().describe('Statusname, z. B. "In Arbeit"'),
        priority: priorityInput.optional(),
        assignee: z.string().max(200).optional().describe('"me", E-Mail oder Name; "none" für nicht zugewiesen'),
        due_before: dateInput.optional().describe("Nur Aufgaben, die spätestens an diesem Datum fällig sind (YYYY-MM-DD)"),
        include_done: z.boolean().optional().describe("Auch erledigte Aufgaben einbeziehen"),
        type: typeInput.optional(),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).default(0),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const projectId = args.project_key ? (await findProject(ws, actor.userId, args.project_key)).id : undefined;
        const assigneeId = args.assignee === undefined ? undefined : args.assignee.toLowerCase() === "none" ? null : await resolveMember(ws, args.assignee, actor.userId);
        const res = await searchForTool(ws, actor.userId, {
          query: args.query,
          projectId,
          statusName: args.status,
          priority: args.priority === undefined ? undefined : parsePriority(args.priority),
          assigneeId,
          dueBefore: args.due_before,
          includeDone: args.include_done,
          type: args.type,
          limit: args.limit,
          offset: args.offset,
        });
        const hasMore = args.offset + res.tickets.length < res.total;
        const text = res.tickets.length
          ? `${res.total} Treffer${hasMore ? ` (zeige ${args.offset + 1}–${args.offset + res.tickets.length}, weitere mit offset=${args.offset + res.tickets.length})` : ""}:\n${res.tickets.map(ticketLine).join("\n")}`
          : "Keine Aufgaben gefunden.";
        return ok(text, { total: res.total, count: res.tickets.length, offset: args.offset, has_more: hasMore, next_offset: hasMore ? args.offset + res.tickets.length : null, tickets: res.tickets });
      }),
  );

  server.registerTool(
    "inhouseticket_get_ticket",
    {
      title: "Aufgabe lesen",
      description: "Liefert eine Aufgabe mit Typ, übergeordneter Aufgabe, untergeordneten Aufgaben, Beschreibung, Status, Priorität, Person, Fälligkeit, Tags, benutzerdefinierten Feldern, Checkliste und den letzten 20 Kommentaren.",
      inputSchema: { key: keyInput },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const { id } = await findTicketByKey(ws, actor.userId, args.key);
        const t = await ticketDetail(ws, id);
        const lines = [
          `# ${t.key}: ${t.title}`,
          `Typ: ${typeName(t.type)}${t.parent ? ` · Übergeordnet: ${t.parent.key} ${t.parent.title}` : ""}`,
          `Space: ${t.project} · Status: ${t.status} · Priorität: ${t.priority} · Person: ${t.assignee ?? "nicht zugewiesen"}${t.further_people.length ? ` · Weitere Personen: ${t.further_people.join(", ")}` : ""}${t.start_date ? ` · Start: ${t.start_date}` : ""} · Fällig: ${t.due_date ?? "–"}`,
          t.labels.length ? `Tags: ${t.labels.join(", ")}` : "",
          t.fields.length ? `Felder: ${t.fields.map((f) => `${f.name}: ${f.value}`).join(" · ")}` : "",
          "",
          t.description ? t.description : "_Keine Beschreibung._",
          t.children.length
            ? `\n## ${t.type === "epic" ? deHierarchy.epicChildren : deHierarchy.subtaskChildren} (${deHierarchy.progress(t.children.filter((c) => c.done).length, t.children.length)})\n${t.children.map((c) => `- **${c.key}** [${typeName(c.type)}] ${c.title} — ${c.status}${c.assignee ? `, ${c.assignee}` : ""}`).join("\n")}`
            : "",
          t.subtasks.length ? `\n## Checkliste\n${t.subtasks.map((s) => `${s.index}. [${s.done ? "x" : " "}] ${s.title}`).join("\n")}` : "",
          t.comments.length ? `\n## Kommentare\n${t.comments.map((c) => `- ${c.author} (${c.created_at.slice(0, 10)}): ${c.body}`).join("\n")}` : "",
        ].filter((l) => l !== "");
        return ok(lines.join("\n"), t);
      }),
  );

  server.registerTool(
    "inhouseticket_create_ticket",
    {
      title: "Aufgabe anlegen",
      description: `Legt eine Aufgabe in einem Space an, optional mit Typ (Epic, Story, Aufgabe, Unteraufgabe), übergeordneter Aufgabe, Beschreibung, Status, Priorität, Person, Fälligkeit, benutzerdefinierten Feldern (fields) und bis zu ${MAX_SUBTASKS} Checklistenpunkten. Gibt die neue Aufgaben-ID zurück.`,
      inputSchema: {
        project_key: z.string().max(10).describe('Kürzel des Space, z. B. "MKT"'),
        title: z.string().min(1).max(MAX_TITLE),
        description: z.string().max(MAX_DESCRIPTION).optional().describe("Leichtes Markdown erlaubt"),
        status: z.string().max(50).optional().describe("Statusname; ohne Angabe der erste offene Status"),
        priority: priorityInput.optional(),
        assignee: z.string().max(200).optional().describe('"me", E-Mail oder Name eines Mitglieds'),
        further_people: z.array(z.string().max(200)).max(MAX_EXTRA_ASSIGNEES).optional().describe("Weitere Personen neben der Hauptperson (\"me\", E-Mail oder Name)"),
        start_date: dateInput.optional(),
        due_date: dateInput.optional(),
        subtasks: z.array(z.string().min(1).max(MAX_TITLE)).max(MAX_SUBTASKS).optional().describe("Checklistenpunkte (Text zum Abhaken, keine eigenen Aufgaben)"),
        type: typeInput.optional().describe('Aufgabentyp, Standard "task" (Aufgabe)'),
        parent_number: parentInput.optional(),
        fields: fieldsInput.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const p = await findProject(ws, actor.userId, args.project_key);
        const statusId = args.status ? (await resolveStatus(ws, p.id, args.status)).id : undefined;
        const assigneeId = args.assignee ? await resolveMember(ws, args.assignee, actor.userId) : undefined;
        const parentId = args.parent_number !== undefined ? await resolveParent(ws, p.id, p.key, args.parent_number) : undefined;
        const created = await createTicket(actor, {
          projectId: p.id,
          type: args.type,
          parentId,
          title: args.title.trim(),
          statusId,
          priority: args.priority === undefined ? undefined : parsePriority(args.priority),
          assigneeId,
          extraAssigneeIds: args.further_people ? await Promise.all(args.further_people.map((p) => resolveMember(ws, p, actor.userId))) : undefined,
          startDate: args.start_date,
          dueDate: args.due_date,
        });
        if (args.description?.trim()) await updateTicket(actor, created.id, { description: args.description });
        if (args.fields && Object.keys(args.fields).length) await updateTicket(actor, created.id, { fields: await fieldValuesByName(ws, p.id, args.fields, (who) => resolveMember(ws, who, actor.userId)) });
        for (const s of args.subtasks ?? []) await createSubtask(actor, created.id, s.trim());
        const key = `${p.key}-${created.number}`;
        const d = await ticketDetail(ws, created.id);
        return ok(`${typeName(d.type)} **${key}** angelegt${d.parent ? ` in ${d.parent.key}` : ""}: ${args.title}`, { key, project_key: p.key, type: d.type, parent_number: d.parent_number });
      }),
  );

  server.registerTool(
    "inhouseticket_update_ticket",
    {
      title: "Aufgabe ändern",
      description: "Ändert Titel, Beschreibung, Status, Priorität, Person, weitere Personen, Start, Fälligkeit, Typ, übergeordnete Aufgabe oder benutzerdefinierte Felder (fields). Nur angegebene Felder ändern sich. assignee, start_date, due_date bzw. parent_number = null entfernt den Wert; further_people ersetzt die Liste ([] leert sie).",
      inputSchema: {
        key: keyInput,
        title: z.string().min(1).max(MAX_TITLE).optional(),
        description: z.string().max(MAX_DESCRIPTION).optional(),
        status: z.string().max(50).optional(),
        priority: priorityInput.optional(),
        assignee: z.string().max(200).nullable().optional(),
        further_people: z.array(z.string().max(200)).max(MAX_EXTRA_ASSIGNEES).optional(),
        start_date: dateInput.nullable().optional(),
        due_date: dateInput.nullable().optional(),
        type: typeInput.optional(),
        parent_number: parentInput.nullable().optional(),
        fields: fieldsInput.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const t = await findTicketByKey(ws, actor.userId, args.key);
        const patch: Parameters<typeof updateTicket>[2] = {};
        if (args.title !== undefined) patch.title = args.title.trim();
        if (args.description !== undefined) patch.description = args.description.trim() === "" ? null : args.description;
        if (args.status !== undefined) patch.statusId = (await resolveStatus(ws, t.projectId, args.status)).id;
        if (args.priority !== undefined) patch.priority = parsePriority(args.priority);
        if (args.assignee !== undefined) patch.assigneeId = args.assignee === null ? null : await resolveMember(ws, args.assignee, actor.userId);
        if (args.further_people !== undefined) patch.extraAssigneeIds = await Promise.all(args.further_people.map((p) => resolveMember(ws, p, actor.userId)));
        if (args.start_date !== undefined) patch.startDate = args.start_date;
        if (args.due_date !== undefined) patch.dueDate = args.due_date;
        if (args.type !== undefined) patch.type = args.type;
        if (args.parent_number !== undefined) patch.parentId = await resolveParent(ws, t.projectId, t.projectKey, args.parent_number);
        if (args.fields && Object.keys(args.fields).length) patch.fields = await fieldValuesByName(ws, t.projectId, args.fields, (who) => resolveMember(ws, who, actor.userId));
        if (Object.keys(patch).length === 0) throw new ToolInputError("Keine Änderung angegeben.");
        await updateTicket(actor, t.id, patch);
        const d = await ticketDetail(ws, t.id);
        return ok(`**${d.key}** aktualisiert — ${typeName(d.type)}${d.parent ? ` in ${d.parent.key}` : ""}, ${d.status}, ${d.priority}${d.assignee ? `, ${d.assignee}` : ""}${d.due_date ? `, fällig ${d.due_date}` : ""}`, { key: d.key, type: d.type, parent_number: d.parent_number, status: d.status, priority: d.priority, assignee: d.assignee, due_date: d.due_date });
      }),
  );

  server.registerTool(
    "inhouseticket_add_comment",
    {
      title: "Kommentar schreiben",
      description: "Schreibt einen Kommentar an eine Aufgabe (leichtes Markdown).",
      inputSchema: { key: keyInput, body: z.string().min(1).max(MAX_COMMENT) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const t = await findTicketByKey(ws, actor.userId, args.key);
        await createComment(actor, t.id, args.body.trim());
        return ok(`Kommentar an ${args.key.toUpperCase()} geschrieben.`, { key: args.key.toUpperCase() });
      }),
  );

  server.registerTool(
    "inhouseticket_toggle_subtask",
    {
      title: "Checklistenpunkt abhaken",
      description: "Hakt einen Punkt der Checkliste ab oder öffnet ihn wieder. Punkt per Nummer (1–5, wie in inhouseticket_get_ticket) oder Text. Unteraufgaben als eigene Aufgaben ändert inhouseticket_update_ticket.",
      inputSchema: {
        key: keyInput,
        subtask: z.union([z.number().int().min(1).max(MAX_SUBTASKS), z.string().min(1).max(MAX_TITLE)]).describe("Nummer oder Text des Checklistenpunkts"),
        done: z.boolean().default(true),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const t = await findTicketByKey(ws, actor.userId, args.key);
        const subtasks = await listSubtasks(ws, t.id);
        const target =
          typeof args.subtask === "number" ? subtasks[args.subtask - 1] : subtasks.find((s) => s.title.toLowerCase() === String(args.subtask).trim().toLowerCase());
        if (!target) throw new ToolInputError(`Checklistenpunkt nicht gefunden. Vorhanden: ${subtasks.map((s, i) => `${i + 1}. ${s.title}`).join("; ") || "keine"}.`);
        await updateSubtask(actor, target.id, { done: args.done });
        return ok(`„${target.title}“ ${args.done ? "abgehakt" : "wieder geöffnet"}.`, { key: args.key.toUpperCase(), subtask: target.title, done: args.done });
      }),
  );

  server.registerTool(
    "inhouseticket_get_workload",
    {
      title: "Auslastung abfragen",
      description: "Auslastung pro Person: offene Aufgaben, Punkte (Dringend 4, Hoch 3, Mittel 2, Niedrig/Keine 1), überfällige Aufgaben und Ampel gegenüber der Überlast-Schwelle. Optional nur für einen Space.",
      inputSchema: { project_key: z.string().max(10).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      run(async () => {
        const projectId = args.project_key ? (await findProject(ws, actor.userId, args.project_key)).id : undefined;
        const d = await getDashboard(ws, { projectId, today: todayInBerlin() });
        const people = d.workload.map((w) => ({ name: w.name, open: w.open, points: w.score, overdue: w.overdue, level: loadLevel(w.score, d.threshold) }));
        const label = { ok: "OK", high: "viel", over: "ÜBERLASTET" } as const;
        const text = `Überlast-Schwelle: ${d.threshold} Punkte\n${people.map((p) => `- ${p.name}: ${p.points} Punkte, ${p.open} offen, ${p.overdue} überfällig — ${label[p.level]}`).join("\n")}`;
        return ok(text, { threshold: d.threshold, people });
      }),
  );

  server.registerTool(
    "inhouseticket_list_members",
    {
      title: "Mitglieder auflisten",
      description: "Listet die aktiven Mitglieder des Workspaces (Name und E-Mail) – für Zuweisungen.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      run(async () => {
        const members = await listMembersForTool(ws);
        const list = members.map((m) => ({ name: m.name, email: m.email, is_me: m.id === actor.userId }));
        return ok(list.map((m) => `- ${m.name} <${m.email}>${m.is_me ? " (du)" : ""}`).join("\n"), { members: list });
      }),
  );

  return server;
}
