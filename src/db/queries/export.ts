import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import deHierarchy from "@/lib/i18n/de/hierarchy";
import { DEFAULT_TICKET_TYPE, isTicketType } from "@/lib/ticket-hierarchy";
import { appliesTo, fieldValueText, type FieldValue } from "@/lib/custom-fields";
import { listFields } from "@/db/queries/custom-fields";

// Full data export of one workspace (KONZEPT §5: "Datenexport CSV/JSON pro Workspace").
// Every query is scoped to the workspace id. Attachment bytes are not included (metadata only).
// Personal lists (ADR 023) are private: their space, statuses and tasks stay out (everything else
// hangs on the tasks and is picked per task).

const PRIORITY = ["keine", "niedrig", "mittel", "hoch", "dringend"] as const;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const day = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : null);

type Row = Record<string, unknown>;

async function rows(query: ReturnType<typeof sql>): Promise<Row[]> {
  return (await db.execute<Row>(query)) as unknown as Row[];
}

export async function exportWorkspace(workspaceId: string) {
  const [ws] = await rows(sql`select name, slug, domain, created_at from workspace where id = ${workspaceId}`);
  const [members, folders, projects, statuses, labels, tickets, ticketLabels, subtasks, comments, attachments, activity, views, prefs] = await Promise.all([
    rows(sql`select u.name, u.email, m.role, m.status, m.created_at from membership m join "user" u on u.id = m.user_id
      where m.workspace_id = ${workspaceId} order by u.name`),
    rows(sql`select id, name from folder where workspace_id = ${workspaceId} order by sort collate "C"`),
    rows(sql`select id, key, name, color, icon, folder_id, ticket_seq, archived_at, created_at from project
      where workspace_id = ${workspaceId} and owner_user_id is null order by sort collate "C"`),
    rows(sql`select s.project_id, s.name, s.category, s.color, s.wip_limit from status s join project sp on sp.id = s.project_id
      where s.workspace_id = ${workspaceId} and sp.owner_user_id is null order by s.sort collate "C"`),
    rows(sql`select name, color from label where workspace_id = ${workspaceId} order by lower(name)`),
    rows(sql`select t.id, t.project_id, p.key || '-' || t.number as key, t.number, t.sort, t.title, t.description, s.name as status,
        t.priority, a.email as assignee,
        coalesce((select array_agg(u.email order by ta.created_at, ta.user_id) from ticket_assignee ta join "user" u on u.id = ta.user_id
          where ta.ticket_id = t.id), '{}') as further_assignees,
        t.start_at, t.due_at, c.email as created_by, t.created_at, t.updated_at, t.completed_at,
        t.type, pt.number as parent_number, tl.name as list_name, sf.name as folder_name
      from ticket t join project p on p.id = t.project_id join status s on s.id = t.status_id
      left join task_list tl on tl.id = t.list_id left join space_folder sf on sf.id = tl.folder_id
      left join "user" a on a.id = t.assignee_id left join "user" c on c.id = t.created_by
      left join ticket pt on pt.id = t.parent_id and pt.project_id = t.project_id
      where t.workspace_id = ${workspaceId} and p.owner_user_id is null order by p.key, t.number`),
    rows(sql`select tl.ticket_id, l.name from ticket_label tl join label l on l.id = tl.label_id
      join ticket t on t.id = tl.ticket_id where t.workspace_id = ${workspaceId} order by l.name`),
    rows(sql`select ticket_id, title, done from subtask where workspace_id = ${workspaceId} order by sort collate "C"`),
    rows(sql`select c.ticket_id, u.email as author, c.body, c.created_at, c.edited_at from comment c
      left join "user" u on u.id = c.author_id where c.workspace_id = ${workspaceId} order by c.created_at`),
    // Version 2: bytes of old in-database images (≤ MAX_ATTACHMENT_BYTES). Files in the file store
    // (ADR 012) can be gigabytes: only their key – they are fetched one by one from the API.
    rows(sql`select a.ticket_id, a.key, a.file_name, a.mime, a.bytes, a.width, a.height, a.created_at, u.email as uploaded_by,
        encode(a.data, 'base64') as data_base64
      from attachment a left join "user" u on u.id = a.uploaded_by where a.workspace_id = ${workspaceId} order by a.created_at`),
    rows(sql`select a.ticket_id, a.type, a.payload, a.via, u.email as actor, a.created_at from activity a
      left join "user" u on u.id = a.actor_id where a.workspace_id = ${workspaceId} and a.ticket_id is not null order by a.created_at`),
    rows(sql`select u.email as owner, p.key as project, v.name, v.filters, v.created_at from saved_view v
      join "user" u on u.id = v.user_id join project p on p.id = v.project_id
      where v.workspace_id = ${workspaceId} and p.owner_user_id is null order by v.created_at`),
    rows(sql`select u.email, up.favorites from user_pref up join "user" u on u.id = up.user_id
      where up.workspace_id = ${workspaceId}`),
  ]);

  const byTicket = <T,>(list: Row[], map: (r: Row) => T) => {
    const out = new Map<string, T[]>();
    for (const r of list) {
      const k = r.ticket_id as string;
      out.set(k, [...(out.get(k) ?? []), map(r)]);
    }
    return out;
  };
  const labelsOf = byTicket(ticketLabels, (r) => r.name as string);
  // Custom fields (ADR 017): per ticket as name → readable text, definitions at the top level.
  const fieldDefs = await listFields(workspaceId);
  const fieldRows = (await db.execute(sql`select v.ticket_id, v.field_id, v.value from ticket_field_value v where v.workspace_id = ${workspaceId}`)) as unknown as Array<Record<string, unknown>>;
  const personIds = [...new Set(fieldRows.flatMap((r) => (Array.isArray(r.value) ? (r.value as string[]) : [])))];
  const personNames = new Map<string, string>(
    personIds.length ? ((await db.execute(sql`select id, name from "user" where id in (${sql.join(personIds.map((id) => sql`${id}`), sql`, `)})`)) as unknown as Array<{ id: string; name: string }>).map((u) => [u.id, u.name]) : [],
  );
  const fieldsOf = new Map<string, Record<string, string>>();
  for (const r of fieldRows) {
    const def = fieldDefs.find((f) => f.id === r.field_id);
    if (!def) continue;
    const text = fieldValueText(def, r.value as FieldValue, (id) => personNames.get(id) ?? "?");
    if (text) fieldsOf.set(r.ticket_id as string, { ...(fieldsOf.get(r.ticket_id as string) ?? {}), [def.name]: text });
  }
  const subtasksOf = byTicket(subtasks, (r) => ({ title: r.title, done: r.done }));
  const commentsOf = byTicket(comments, (r) => ({ author: r.author, body: r.body, created_at: iso(r.created_at), edited_at: iso(r.edited_at) }));
  const attachmentsOf = byTicket(attachments, (r) => ({ file_name: r.file_name, mime: r.mime, bytes: r.bytes, width: r.width, height: r.height, uploaded_by: r.uploaded_by, created_at: iso(r.created_at), data_base64: (r.data_base64 as string | null) ?? null, ...(r.data_base64 ? {} : { download: `/api/w/${workspaceId}/attachments/${String(r.key)}` }) }));
  const activityOf = byTicket(activity, (r) => ({ type: r.type as string, payload: (r.payload ?? {}) as Record<string, unknown>, via: r.via as string, actor: (r.actor as string | null) ?? null, created_at: iso(r.created_at) }));
  const projectKey = new Map(projects.map((p) => [p.id as string, p.key as string]));
  const withoutProjectId = (t: (typeof ticketRows)[number]) => {
    const { project_id, ...rest } = t;
    void project_id;
    return rest;
  };
  const folderName = new Map(folders.map((f) => [f.id as string, f.name as string]));

  const ticketRows = tickets.map((t) => ({
    project_id: t.project_id as string,
    key: t.key as string,
    number: t.number as number,
    /** Manual order (fractional index, compare as plain strings). */
    sort: t.sort as string,
    // Hierarchy (still version 2: readers treat a missing type as "task" and a missing
    // parentNumber as "no parent"). parentNumber is the parent's number in the same project.
    type: isTicketType(t.type) ? t.type : DEFAULT_TICKET_TYPE,
    parentNumber: (t.parent_number as number | null) ?? null,
    title: t.title as string,
    // Folder and list inside the space (ADR 018); null = directly in the space. Optional for readers.
    folder: (t.folder_name as string | null) ?? null,
    list: (t.list_name as string | null) ?? null,
    description: (t.description as string | null) ?? null,
    status: t.status as string,
    priority: PRIORITY[t.priority as number] ?? "keine",
    assignee: (t.assignee as string | null) ?? null,
    // Version 2 as well: readers treat missing fields as "nobody" and "no start".
    further_assignees: (t.further_assignees as string[] | null) ?? [],
    start_date: day(t.start_at),
    due_date: day(t.due_at),
    labels: labelsOf.get(t.id as string) ?? [],
    fields: fieldsOf.get(t.id as string) ?? {},
    created_by: (t.created_by as string | null) ?? null,
    created_at: iso(t.created_at),
    updated_at: iso(t.updated_at),
    completed_at: iso(t.completed_at),
    subtasks: subtasksOf.get(t.id as string) ?? [],
    comments: commentsOf.get(t.id as string) ?? [],
    attachments: attachmentsOf.get(t.id as string) ?? [],
    activity: activityOf.get(t.id as string) ?? [],
  }));

  return {
    format: "inhouseticket-export",
    // 2: adds ticket number/sort, activity, attachment bytes, ticket_seq, saved views and favorites;
    // later, without a version bump: ticket type and parentNumber (optional for readers).
    version: 2,
    exported_at: new Date().toISOString(),
    workspace: { name: ws?.name, slug: ws?.slug, domain: ws?.domain, created_at: iso(ws?.created_at) },
    members: members.map((m) => ({ name: m.name, email: m.email, role: m.role, status: m.status, joined_at: iso(m.created_at) })),
    projects: projects.map((p) => ({
      key: p.key,
      name: p.name,
      color: p.color,
      icon: p.icon,
      folder: p.folder_id ? (folderName.get(p.folder_id as string) ?? null) : null,
      ticket_seq: p.ticket_seq as number,
      archived_at: iso(p.archived_at),
      created_at: iso(p.created_at),
      statuses: statuses.filter((s) => s.project_id === p.id).map((s) => ({ name: s.name, category: s.category, color: s.color, wip_limit: s.wip_limit })),
      // Labels are workspace-wide (ADR 010); per project: the ones its tickets carry (old readers).
      labels: labels.filter((l) => ticketRows.some((t) => t.project_id === p.id && t.labels.includes(l.name as string))).map((l) => ({ name: l.name, color: l.color })),
      tickets: ticketRows.filter((t) => t.project_id === p.id).map(withoutProjectId),
    })),
    labels: labels.map((l) => ({ name: l.name as string, color: l.color as string })),
    custom_fields: fieldDefs.map((f) => ({
      name: f.name,
      type: f.type,
      options: f.options.map((o) => ({ name: o.name, color: o.color })),
      config: f.config,
      spaces: f.spaceIds === null ? null : projects.filter((p) => appliesTo(f, p.id as string)).map((p) => p.key as string),
    })),
    folders: folders.map((f) => f.name as string),
    saved_views: views.map((v) => ({ owner: v.owner as string, project: v.project as string, name: v.name as string, query: String((v.filters as { query?: unknown } | null)?.query ?? ""), created_at: iso(v.created_at) })),
    favorites: prefs
      .map((p) => ({ email: p.email as string, projects: ((p.favorites as string[] | null) ?? []).flatMap((id) => projectKey.get(id) ?? []) }))
      .filter((f) => f.projects.length > 0),
  };
}

export type WorkspaceExport = Awaited<ReturnType<typeof exportWorkspace>>;

export const TICKET_CSV_HEADER = ["ID", "Space", "Titel", "Status", "Priorität", "Zuständig", "Fällig", "Tags", "Unteraufgaben", "Kommentare", "Erstellt", "Geändert", "Erledigt", "Beschreibung", "Typ", "Übergeordnet", "Weitere Personen", "Start"] as const;

/** One row per ticket for spreadsheets. */
export function ticketCsvRows(data: WorkspaceExport) {
  return data.projects.flatMap((p) =>
    p.tickets.map((t) => [
      t.key,
      p.name as string,
      t.title,
      t.status,
      t.priority,
      t.assignee,
      t.due_date,
      t.labels.join(", "),
      t.subtasks.length ? `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length}` : "",
      t.comments.length,
      t.created_at?.slice(0, 10) ?? "",
      t.updated_at?.slice(0, 10) ?? "",
      t.completed_at?.slice(0, 10) ?? "",
      t.description,
      deHierarchy.types[t.type],
      t.parentNumber === null ? "" : `${String(p.key)}-${t.parentNumber}`,
      t.further_assignees.join(", "),
      t.start_date,
    ]),
  );
}
