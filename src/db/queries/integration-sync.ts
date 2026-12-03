import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { lastProjectSort } from "@/db/queries/explorer";
import { ensureLabels } from "@/db/queries/labels";
import { createProjectWithDefaults, nextTicketNumber, projectKeyTaken } from "@/db/queries/projects";
import { activity, comment, externalRef, fieldMapping, integration, membership, notification, project, spaceFolder, status, subtask, syncRun, taskList, ticket, ticketAssignee, ticketFieldValue, ticketGroupAssignee, ticketLabel, ticketResponsible, user } from "@/db/schema";
import { ensureGroups } from "@/db/queries/groups";
import { cleanListName, createSpaceFolder, createTaskList, ListError, renameTaskList } from "@/db/queries/lists";
import { createAttachment, PartError } from "@/db/queries/ticket-parts";
import { ConnectorError } from "@/lib/integrations/types";
import { createField, FieldError, listFields, updateField } from "@/db/queries/custom-fields";
import type { Tx } from "@/db/queries/workspaces";
import { fieldValueText, normalizeFieldValue, type FieldDef, type FieldValue } from "@/lib/custom-fields";
import { fieldDefinition, planValue, readField, timingOf } from "@/lib/integrations/field-import";
import { namesAnchor } from "@/lib/timing";
import { keyBetween } from "@/lib/fractional";
import type { Category } from "@/lib/import/source";
import type { IntegrationConfig } from "@/db/queries/integrations";
import { desiredParents, foldChecklist, isResponsibleField, mergeChecklist, suggestStatus, targetCategory, taskLabels, taskPeople, ticketFields, isStatusTarget, type StatusSuggestion } from "@/lib/integrations/mapping";
import type { ProviderId, SyncTrigger } from "@/lib/integrations/providers";
import type { ExternalAttachment, ExternalComment, ExternalGroup, ExternalPerson, ExternalStatus, ExternalTask } from "@/lib/integrations/types";
import { MAX_COMMENT, MAX_EXTRA_RESPONSIBLES, MAX_FILE_BYTES, MAX_GROUPS_PER_TICKET, MAX_SUBTASKS } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";
import { suggestProjectKey } from "@/lib/project-key";
import { initialSortKey } from "@/lib/sort-key";
import { dueDateToTimestamp } from "@/lib/validation/ticket";

// Database side of the sync engine (src/lib/integrations/engine.ts): lease, run protocol and the
// idempotent writes. All writes are scoped to the integration's workspace; tickets are written
// directly (no notifications, no per-field activity) – a sync is not a person editing.

// ---------------------------------------------------------------------------
// Lease and run protocol
// ---------------------------------------------------------------------------

export type SyncIntegration = { id: string; workspaceId: string; provider: ProviderId; config: IntegrationConfig; createdBy: string | null };

/**
 * Takes the lease if free (or expired). Returns null when another worker holds it. A CSV import
 * keeps a pending "Jetzt abgleichen" request (`keepRequest`) for the API sync that follows.
 */
export async function claimIntegration(integrationId: string, leaseMs: number, options: { keepRequest?: boolean } = {}): Promise<SyncIntegration | null> {
  const [row] = await db
    .update(integration)
    .set({ lockedUntil: new Date(Date.now() + leaseMs), ...(options.keepRequest ? {} : { syncRequestedAt: null }) })
    .where(and(eq(integration.id, integrationId), or(isNull(integration.lockedUntil), lt(integration.lockedUntil, new Date()))))
    .returning({ id: integration.id, workspaceId: integration.workspaceId, provider: integration.provider, config: integration.config, createdBy: integration.createdBy });
  return row ? { ...row, provider: row.provider as ProviderId, config: row.config as IntegrationConfig } : null;
}

export async function renewLease(integrationId: string, leaseMs: number) {
  await db.update(integration).set({ lockedUntil: new Date(Date.now() + leaseMs) }).where(eq(integration.id, integrationId));
}

export async function releaseIntegration(
  integ: SyncIntegration,
  patch: { lastSyncAt?: Date; status?: "active" | "error"; lastError?: string | null; clearFullResync?: boolean },
) {
  await db
    .update(integration)
    .set({
      lockedUntil: null,
      ...(patch.lastSyncAt ? { lastSyncAt: patch.lastSyncAt } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      ...(patch.clearFullResync ? { config: sql`${integration.config} - 'fullResync' - 'refreshPeople'` } : {}),
    })
    .where(and(eq(integration.id, integ.id), eq(integration.workspaceId, integ.workspaceId)));
}

/**
 * Active integrations whose interval is over or that were asked to sync, and not running. With a
 * healthy webhook the poll is only the safety net and runs every `webhookIntervalMs`.
 */
export async function dueIntegrationIds(intervalMs: number, webhookIntervalMs = intervalMs): Promise<string[]> {
  const before = new Date(Date.now() - intervalMs).toISOString();
  const beforeHook = new Date(Date.now() - webhookIntervalMs).toISOString();
  const rows = await db
    .select({ id: integration.id })
    .from(integration)
    .where(
      and(
        eq(integration.status, "active"),
        or(isNull(integration.lockedUntil), lt(integration.lockedUntil, new Date())),
        or(
          isNull(integration.lastSyncAt),
          sql`${integration.lastSyncAt} < (case when ${integration.webhookStatus} = 'active' then ${beforeHook}::timestamptz else ${before}::timestamptz end)`,
          isNotNull(integration.syncRequestedAt),
        ),
      ),
    )
    .orderBy(asc(sql`coalesce(${integration.lastSyncAt}, 'epoch'::timestamptz)`));
  return rows.map((r) => r.id);
}

export type RunCursor = {
  phase?: "tasks" | "links" | "comments";
  query?: number;
  page?: number;
  /** ISO – the delta start of this run (null = everything). */
  since?: string | null;
  /** ISO – newest external change seen; the next run's delta starts here. */
  maxUpdated?: string | null;
};

export type RunCounts = { read: number; created: number; updated: number; unchanged: number; skipped: number; errors: number; comments: number; unlinked: number; duplicates: number; attachments?: number; views?: number };
export const emptyCounts = (): RunCounts => ({ read: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, errors: 0, comments: 0, unlinked: 0, duplicates: 0 });

/**
 * Resumes the unfinished API run of this integration (crash, restart) or starts a new one. CSV
 * imports have their own runs and cursor (src/lib/integrations/csv-import.ts) and are left alone.
 */
export async function openRun(integ: SyncIntegration, trigger: SyncTrigger): Promise<{ id: string; counts: RunCounts; cursor: RunCursor; resumed: boolean }> {
  const [open] = await db
    .select({ id: syncRun.id, counts: syncRun.counts, cursor: syncRun.cursor })
    .from(syncRun)
    .where(and(eq(syncRun.integrationId, integ.id), eq(syncRun.workspaceId, integ.workspaceId), isNull(syncRun.finishedAt), ne(syncRun.trigger, "csv")))
    .orderBy(desc(syncRun.startedAt))
    .limit(1);
  if (open) return { id: open.id, counts: { ...emptyCounts(), ...open.counts }, cursor: open.cursor as RunCursor, resumed: true };
  const [created] = await db.insert(syncRun).values({ workspaceId: integ.workspaceId, integrationId: integ.id, trigger }).returning({ id: syncRun.id });
  return { id: created!.id, counts: emptyCounts(), cursor: {}, resumed: false };
}

export async function saveRun(integ: SyncIntegration, runId: string, counts: RunCounts, cursor: RunCursor) {
  await db.update(syncRun).set({ counts, cursor }).where(and(eq(syncRun.id, runId), eq(syncRun.workspaceId, integ.workspaceId)));
}

export async function finishRun(integ: SyncIntegration, runId: string, counts: RunCounts, cursor: RunCursor, error: string | null) {
  await db
    .update(syncRun)
    .set({ counts, cursor, error: error?.slice(0, 500) ?? null, finishedAt: new Date() })
    .where(and(eq(syncRun.id, runId), eq(syncRun.workspaceId, integ.workspaceId)));
}

/** Where the next delta starts: newest change seen by the last run that finished without error. */
export async function lastDeltaMark(integ: SyncIntegration): Promise<Date | null> {
  const [row] = await db
    .select({ cursor: syncRun.cursor })
    .from(syncRun)
    .where(and(eq(syncRun.integrationId, integ.id), eq(syncRun.workspaceId, integ.workspaceId), isNotNull(syncRun.finishedAt), isNull(syncRun.error), ne(syncRun.trigger, "csv")))
    .orderBy(desc(syncRun.finishedAt))
    .limit(1);
  const iso = (row?.cursor as RunCursor | undefined)?.maxUpdated;
  return iso ? new Date(iso) : null;
}

/** Who appears as creator of synced tickets: the person who connected, else the first owner. */
export async function syncActor(integ: SyncIntegration): Promise<string | null> {
  const rows = await db
    .select({ userId: membership.userId, role: membership.role })
    .from(membership)
    .where(and(eq(membership.workspaceId, integ.workspaceId), eq(membership.status, "active")))
    .orderBy(asc(membership.createdAt));
  if (integ.createdBy && rows.some((r) => r.userId === integ.createdBy)) return integ.createdBy;
  return rows.find((r) => r.role === "owner")?.userId ?? rows[0]?.userId ?? null;
}

// ---------------------------------------------------------------------------
// Writer
// ---------------------------------------------------------------------------

type StatusRow = { id: string; name: string; category: Category; sort: string };
export type UpsertResult = "created" | "updated" | "unchanged" | "skipped";

export type WriterOptions = {
  /** People without ids or e-mails (CSV): resolve to a member id. Default: the confirmed user mapping. */
  person?: (p: ExternalPerson) => string | null;
  /** Import, not sync: an existing ticket (from an earlier import or the API sync) is never touched. */
  createOnly?: boolean;
  /** One-off after ADR 024: unchanged tasks still get creator, responsible people, groups and checklist (see refreshPeople). */
  refreshPeople?: boolean;
  /**
   * Delta sync (feedback 2026-12-03): changes made in the source notify people like a change made
   * here – assignment and status. Never on a first or full import (thousands at once).
   */
  notify?: boolean;
};

/** External key of a folder/list from a source without ids (CSV): space + names, hashed to fit. */
function nameKey(projectId: string, name: string): string {
  return `name:${createHash("sha256").update(`${projectId}\u0000${name.toLowerCase()}`).digest("hex").slice(0, 40)}`;
}

/** Custom field values of one ticket: upsert, null deletes (ADR 017; written without activity like the rest of a sync). */
async function writeFieldValues(tx: Tx, workspaceId: string, ticketId: string, values: Map<string, FieldValue | null>) {
  const clear = [...values].filter(([, v]) => v === null).map(([id]) => id);
  const set = [...values].filter((e): e is [string, FieldValue] => e[1] !== null);
  if (clear.length) await tx.delete(ticketFieldValue).where(and(eq(ticketFieldValue.ticketId, ticketId), eq(ticketFieldValue.workspaceId, workspaceId), inArray(ticketFieldValue.fieldId, clear)));
  if (set.length) {
    await tx
      .insert(ticketFieldValue)
      .values(set.map(([fieldId, value]) => ({ ticketId, fieldId, workspaceId, value })))
      .onConflictDoUpdate({ target: [ticketFieldValue.ticketId, ticketFieldValue.fieldId], set: { value: sql`excluded."value"`, updatedAt: new Date() } });
  }
}

/** Holds the per-run caches (projects, statuses, labels, mappings); one instance per run. */
export class SyncWriter {
  private readonly ws: string;
  private statusMap = new Map<string, StatusSuggestion>();
  private userMap = new Map<string, string | null>();
  private activeMembers = new Set<string>();
  /** Member who gets the work of people without an account here (ADR 021); null = nobody. */
  private fallback: string | null = null;
  private readonly newStatuses = new Map<string, { status: ExternalStatus; suggestion: StatusSuggestion }>();
  private readonly projects = new Map<string, string>();
  private readonly statuses = new Map<string, StatusRow[]>();
  private readonly labels = new Map<string, string>();
  private readonly tops = new Map<string, string | null>();
  /** Folders and lists inside spaces (ADR 018): "<project>|<external key>" → local id (null = none). */
  private readonly folderIds = new Map<string, string | null>();
  private readonly listIds = new Map<string, string | null>();
  /** Custom fields by lower-case name (ADR 017/018), loaded on first use. */
  private fieldsByName: Map<string, FieldDef> | null = null;
  private readonly fieldRefs = new Set<string>();
  /** ClickUp people fields that mean "Verantwortlich" (ADR 024); the view sync maps their columns. */
  readonly responsibleFieldIds = new Set<string>();
  /** Person groups (ADR 024): source group id → its members (from listGroups) and the local id. */
  private readonly groupMembers = new Map<string, ExternalPerson[]>();
  private readonly groupIds = new Map<string, string | null>();

  constructor(
    private readonly integ: SyncIntegration,
    private readonly actorId: string,
    private readonly sourceName: string,
    /** Space id → name, for new projects. */
    private readonly spaceNames: Map<string, string>,
    private readonly options: WriterOptions = {},
  ) {
    this.ws = integ.workspaceId;
  }

  async load() {
    const [maps, members] = await Promise.all([
      db
        .select({ kind: fieldMapping.kind, externalValue: fieldMapping.externalValue, localValue: fieldMapping.localValue, meta: fieldMapping.meta })
        .from(fieldMapping)
        .where(and(eq(fieldMapping.integrationId, this.integ.id), eq(fieldMapping.workspaceId, this.ws))),
      db
        .select({ userId: membership.userId, email: user.email })
        .from(membership)
        .innerJoin(user, eq(user.id, membership.userId))
        .where(and(eq(membership.workspaceId, this.ws), eq(membership.status, "active"))),
    ]);
    this.activeMembers = new Set(members.map((m) => m.userId));
    const chosen = this.integ.config.fallbackUserId;
    this.fallback = chosen === undefined ? (members.find((m) => m.email.toLowerCase().startsWith("clickup@"))?.userId ?? null) : chosen && this.activeMembers.has(chosen) ? chosen : null;
    for (const m of maps) {
      if (m.kind === "status" && isStatusTarget(m.localValue)) {
        const cat = m.meta.category;
        const category: Category = cat === "open" || cat === "active" || cat === "done" ? cat : targetCategory(m.localValue, "open");
        this.statusMap.set(m.externalValue.toLowerCase(), { target: m.localValue, category });
      } else if (m.kind === "user") {
        this.userMap.set(m.externalValue, m.localValue && this.activeMembers.has(m.localValue) ? m.localValue : null);
      }
    }
  }

  /** Members of the source's groups (ADR 024), read once per run; groups then get their members here. */
  setGroupMembers(groups: ExternalGroup[]) {
    for (const g of groups) this.groupMembers.set(g.id, g.members);
  }

  /** Member for a person of the source, without the fallback (group members: a former colleague is no member). */
  private exactMember(person: ExternalPerson): string | null {
    const id = this.options.person ? this.options.person(person) : (this.userMap.get(person.id) ?? null);
    return id && this.activeMembers.has(id) ? id : null;
  }

  /** Local groups of a task (ADR 024): created with their members on first sight, by name. */
  private async groupsFor(task: ExternalTask): Promise<string[]> {
    const out: string[] = [];
    for (const g of task.groupAssignees.slice(0, MAX_GROUPS_PER_TICKET)) {
      if (!this.groupIds.has(g.id)) {
        const memberIds = (this.groupMembers.get(g.id) ?? g.members).map((p) => this.exactMember(p)).filter((id): id is string => Boolean(id));
        const ids = await ensureGroups(this.ws, [{ name: g.name, color: g.color, memberIds }]);
        this.groupIds.set(g.id, [...ids.values()][0] ?? null);
      }
      const id = this.groupIds.get(g.id);
      if (id && !out.includes(id)) out.push(id);
    }
    return out;
  }

  /** "Verantwortlich" from the source's people field (ADR 024): members, unique, never the creator. */
  private responsiblesFor(task: ExternalTask, creator: string | null): string[] {
    const people = task.customFields.filter(isResponsibleField).flatMap((f) => {
      const read = readField(f);
      return read.kind === "people" ? read.people : [];
    });
    const ids = people.map((p) => this.member(p));
    return [...new Set(ids.filter((id): id is string => Boolean(id) && id !== creator))].slice(0, MAX_EXTRA_RESPONSIBLES);
  }

  /** Member for a person of the source; people without an account here go to the fallback (ADR 021). */
  private member(person: ExternalPerson | null | undefined): string | null {
    if (!person) return null;
    const id = this.options.person ? this.options.person(person) : (this.userMap.get(person.id) ?? null);
    return id && this.activeMembers.has(id) ? id : this.fallback;
  }

  /** Project for a space: created on first use (one project per space), found again via external_ref. */
  async projectFor(spaceId: string): Promise<string> {
    const cached = this.projects.get(spaceId);
    if (cached) return cached;
    const [ref] = await db
      .select({ id: externalRef.id, localId: externalRef.localId, exists: sql<boolean>`exists (select 1 from "project" p where p."id" = "external_ref"."local_id" and p."workspace_id" = ${this.ws})` })
      .from(externalRef)
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, "space"), eq(externalRef.externalId, spaceId)))
      .limit(1);
    if (ref?.exists) {
      this.projects.set(spaceId, ref.localId);
      return ref.localId;
    }
    const name = (this.spaceNames.get(spaceId) ?? "ClickUp").replace(/\s+/g, " ").trim().slice(0, 100) || "ClickUp";
    // The same space reached the other way in (CSV knows only the space name, the API its id):
    // a project of this integration with the space's name is that space.
    if (!ref) {
      const [same] = await db
        .select({ id: project.id })
        .from(externalRef)
        .innerJoin(project, and(eq(project.id, externalRef.localId), eq(project.workspaceId, this.ws)))
        .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "space"), sql`lower(${project.name}) = lower(${name})`))
        .limit(1);
      if (same) {
        await db.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "space", externalId: spaceId, localId: same.id }).onConflictDoNothing();
        this.projects.set(spaceId, same.id);
        return same.id;
      }
    }
    const key = await this.freeKey(name);
    const colors = Object.values(PALETTE);
    const projectId = await db.transaction(async (tx) => {
      const count = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(project).where(eq(project.workspaceId, this.ws));
      const { project: p } = await createProjectWithDefaults(tx, {
        workspaceId: this.ws,
        name,
        key,
        color: colors[(count[0]?.n ?? 0) % colors.length]!,
        sort: keyBetween(await lastProjectSort(this.ws, null), null),
      });
      if (ref) await tx.update(externalRef).set({ localId: p.id }).where(eq(externalRef.id, ref.id));
      else await tx.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "space", externalId: spaceId, localId: p.id });
      return p.id;
    });
    this.projects.set(spaceId, projectId);
    return projectId;
  }

  private async freeKey(name: string): Promise<string> {
    const base = suggestProjectKey(name).slice(0, 8);
    if (!(await projectKeyTaken(this.ws, base))) return base;
    for (let n = 2; n < 1000; n++) {
      const key = `${base}${n}`.slice(0, 10);
      if (!(await projectKeyTaken(this.ws, key))) return key;
    }
    throw new Error("no_free_project_key");
  }

  private async statusesOf(projectId: string): Promise<StatusRow[]> {
    let rows = this.statuses.get(projectId);
    if (!rows) {
      rows = await db
        .select({ id: status.id, name: status.name, category: status.category, sort: status.sort })
        .from(status)
        .where(and(eq(status.projectId, projectId), eq(status.workspaceId, this.ws)))
        .orderBy(asc(status.sort));
      this.statuses.set(projectId, rows);
    }
    return rows;
  }

  /** Local status for an external one, via the confirmed mapping (or a suggestion for new names). */
  async statusFor(projectId: string, ext: ExternalStatus): Promise<StatusRow> {
    const extName = ext.name.trim();
    const key = extName.toLowerCase();
    let mapping = this.statusMap.get(key);
    if (!mapping) {
      mapping = extName ? suggestStatus(ext) : { target: "Offen", category: "open" };
      this.statusMap.set(key, mapping);
      if (extName) this.newStatuses.set(key, { status: ext, suggestion: mapping });
    }
    const rows = await this.statusesOf(projectId);
    if (mapping.target !== "own") {
      const wanted = mapping.target.toLowerCase();
      const cat = targetCategory(mapping.target, mapping.category);
      return rows.find((s) => s.name.toLowerCase() === wanted) ?? rows.find((s) => s.category === cat) ?? rows[0]!;
    }
    const name = extName.slice(0, 50);
    const found = rows.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (found) return found;
    const [created] = await db
      .insert(status)
      .values({
        workspaceId: this.ws,
        projectId,
        name,
        color: ext.color && /^#[0-9a-f]{6}$/i.test(ext.color) ? ext.color : "#78716C",
        category: mapping.category,
        sort: keyBetween(rows.at(-1)?.sort ?? initialSortKey(0), null),
      })
      .returning({ id: status.id, name: status.name, category: status.category, sort: status.sort });
    rows.push(created!);
    return created!;
  }

  /** Suggestions for statuses first seen during the run, so the settings page can show them. */
  async flushStatusMappings() {
    if (!this.newStatuses.size) return;
    await db
      .insert(fieldMapping)
      .values(
        [...this.newStatuses.values()].map(({ status: s, suggestion }) => ({
          workspaceId: this.ws,
          integrationId: this.integ.id,
          kind: "status",
          externalValue: s.name.trim().slice(0, 200),
          localValue: suggestion.target,
          meta: { category: suggestion.category, color: s.color, type: s.type, auto: true },
        })),
      )
      .onConflictDoNothing();
    this.newStatuses.clear();
  }

  /** Workspace-wide labels (ADR 010), cached by lower-case name for the whole run. */
  private async labelIds(names: string[]): Promise<string[]> {
    if (!names.length) return [];
    const missing = names.filter((n) => !this.labels.has(n.toLowerCase()));
    if (missing.length) for (const [k, v] of await ensureLabels(db, this.ws, missing)) this.labels.set(k, v);
    return [...new Set(names.map((n) => this.labels.get(n.toLowerCase())).filter((id): id is string => Boolean(id)))];
  }

  private async topSort(projectId: string): Promise<string | null> {
    if (!this.tops.has(projectId)) {
      const [top] = await db
        .select({ sort: ticket.sort })
        .from(ticket)
        .where(and(eq(ticket.projectId, projectId), eq(ticket.workspaceId, this.ws)))
        .orderBy(asc(ticket.sort))
        .limit(1);
      this.tops.set(projectId, top?.sort ?? null);
    }
    return this.tops.get(projectId) ?? null;
  }

  /** Local id behind an external folder/list, with the target still in this project; undefined = no ref. */
  private async refTarget(kind: "folder" | "list", externalId: string, projectId: string): Promise<{ refId: string; localId: string | null } | undefined> {
    const table = kind === "folder" ? spaceFolder : taskList;
    const [ref] = await db
      .select({ id: externalRef.id, localId: externalRef.localId, alive: sql<boolean>`exists (select 1 from ${table} x where x."id" = "external_ref"."local_id" and x."workspace_id" = ${this.ws} and x."project_id" = ${projectId})` })
      .from(externalRef)
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, kind), eq(externalRef.externalId, externalId)))
      .limit(1);
    if (!ref) return undefined;
    return { refId: ref.id, localId: ref.alive ? ref.localId : null };
  }

  /**
   * Folder of a task inside its space (ADR 018): found via external_ref, else a folder with the same
   * name in the space (made by hand or reached the other way in), else created. A folder deleted
   * here stays deleted. Sources without ids (CSV) are keyed by space and name.
   */
  private async folderFor(projectId: string, task: ExternalTask): Promise<string | null> {
    const name = cleanListName(task.folderName ?? "");
    if (!name) return null;
    const key = task.folderId ?? nameKey(projectId, name);
    const cacheKey = `${projectId}|${key}`;
    if (this.folderIds.has(cacheKey)) return this.folderIds.get(cacheKey)!;
    const ref = await this.refTarget("folder", key, projectId);
    let id: string | null = ref ? ref.localId : null;
    if (!ref) {
      const [same] = await db
        .select({ id: spaceFolder.id })
        .from(spaceFolder)
        .where(and(eq(spaceFolder.projectId, projectId), eq(spaceFolder.workspaceId, this.ws), sql`lower(${spaceFolder.name}) = lower(${name})`))
        .orderBy(asc(spaceFolder.sort))
        .limit(1);
      try {
        id = same?.id ?? (await createSpaceFolder(this.ws, projectId, name)).id;
        await db.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "folder", externalId: key, localId: id }).onConflictDoNothing();
      } catch (e) {
        if (!(e instanceof ListError)) throw e;
        id = null;
      }
    }
    this.folderIds.set(cacheKey, id);
    return id;
  }

  /** List of a task inside its space (same rules as folderFor); a list renamed in the source follows. */
  async listFor(projectId: string, task: ExternalTask): Promise<string | null> {
    const name = cleanListName(task.listName ?? "");
    if (!name) return null;
    const folderName = cleanListName(task.folderName ?? "");
    const key = task.listId ?? nameKey(projectId, `${folderName}\u0000${name}`);
    const cacheKey = `${projectId}|${key}`;
    if (this.listIds.has(cacheKey)) return this.listIds.get(cacheKey)!;
    const ref = await this.refTarget("list", key, projectId);
    let id: string | null = ref ? ref.localId : null;
    if (ref?.localId && task.listId) {
      const [cur] = await db.select({ name: taskList.name }).from(taskList).where(eq(taskList.id, ref.localId)).limit(1);
      if (cur && cur.name !== name) await renameTaskList(this.ws, ref.localId, name);
    }
    if (!ref) {
      const folderId = await this.folderFor(projectId, task);
      const [same] = await db
        .select({ id: taskList.id })
        .from(taskList)
        .where(and(eq(taskList.projectId, projectId), eq(taskList.workspaceId, this.ws), folderId ? eq(taskList.folderId, folderId) : isNull(taskList.folderId), sql`lower(${taskList.name}) = lower(${name})`))
        .orderBy(asc(taskList.sort))
        .limit(1);
      try {
        id = same?.id ?? (await createTaskList(this.ws, { projectId, folderId, name })).id;
        await db.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "list", externalId: key, localId: id }).onConflictDoNothing();
      } catch (e) {
        if (!(e instanceof ListError)) throw e;
        id = null;
      }
    }
    this.listIds.set(cacheKey, id);
    return id;
  }

  private async fieldMap(): Promise<Map<string, FieldDef>> {
    if (!this.fieldsByName) this.fieldsByName = new Map((await listFields(this.ws)).map((f) => [f.name.toLowerCase(), f]));
    return this.fieldsByName;
  }

  private remember(field: FieldDef) {
    this.fieldsByName?.set(field.name.toLowerCase(), field);
    return field;
  }

  /**
   * Custom field values of a task (ADR 017/018): fields with the same name become one field
   * (created on first sight, limited to the spaces they appear in), options are matched by name and
   * added when new. Field id → value; null clears. Values that do not fit the field are left alone.
   */
  async fieldValuesFor(projectId: string, task: ExternalTask): Promise<Map<string, FieldValue | null>> {
    const out = new Map<string, FieldValue | null>();
    if (!task.customFields.length) return out;
    const fields = await this.fieldMap();
    for (const ext of task.customFields) {
      // "Verantwortlicher" goes to the responsible people (ADR 024), not into a custom field.
      if (isResponsibleField(ext)) {
        this.responsibleFieldIds.add(ext.id);
        continue;
      }
      const def = fieldDefinition(ext);
      if (!def) continue;
      let local = fields.get(def.name.toLowerCase());
      try {
        if (!local) local = this.remember(await createField(this.ws, { name: def.name, type: def.type, options: def.options, config: def.config, spaceIds: [projectId] }));
        else if (local.spaceIds && !local.spaceIds.includes(projectId)) local = this.remember(await updateField(this.ws, local.id, { spaceIds: [...local.spaceIds, projectId] }));
      } catch (e) {
        if (e instanceof FieldError) continue;
        throw e;
      }
      // The ClickUp field id stays usable (ClickUp-compatible API, ADR 020); several ids may point to one field.
      if (!this.fieldRefs.has(ext.id)) {
        this.fieldRefs.add(ext.id);
        await db.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "field", externalId: ext.id.slice(0, 100), localId: local.id }).onConflictDoNothing();
      }
      const plan = planValue(readField(ext), local.type);
      let raw: unknown;
      if (plan.kind === "skip") continue;
      if (plan.kind === "clear") raw = null;
      else if (plan.kind === "value") raw = plan.value;
      else if (plan.kind === "people") {
        const ids = [...new Set(plan.people.map((p) => this.member(p)).filter((id): id is string => Boolean(id)))];
        if (!ids.length) continue;
        raw = ids;
      } else {
        const missing = plan.names.filter((n) => !local!.options.some((o) => o.name.toLowerCase() === n.toLowerCase()));
        if (missing.length) {
          const color = (n: string) => ext.options.find((o) => o.name.toLowerCase() === n.toLowerCase())?.color?.toUpperCase();
          try {
            local = this.remember(
              await updateField(this.ws, local.id, {
                options: [...local.options.map((o) => ({ id: o.id, name: o.name, color: o.color })), ...missing.map((n) => ({ name: n, ...(color(n) ? { color: color(n) } : {}) }))],
              }),
            );
          } catch (e) {
            if (e instanceof FieldError) continue;
            throw e;
          }
        }
        const ids = plan.names.map((n) => local!.options.find((o) => o.name.toLowerCase() === n.replace(/\s+/g, " ").trim().toLowerCase())?.id).filter((id): id is string => Boolean(id));
        raw = local.type === "select" ? (ids[0] ?? null) : ids;
      }
      const checked = normalizeFieldValue(local, raw);
      if ("value" in checked) out.set(local.id, checked.value);
    }
    return out;
  }

  /**
   * Creates or updates the ticket of one task, idempotent via external_ref. Unchanged tasks (same
   * external change date) are skipped. Parent links are set later by linkHierarchy(). A ticket
   * deleted by hand stays deleted.
   */
  async upsertTask(task: ExternalTask): Promise<UpsertResult> {
    const fields = ticketFields(task, this.sourceName);
    if (!fields || !task.spaceId) return "skipped";
    const [ref] = await db
      .select({ id: externalRef.id, localId: externalRef.localId, externalUpdatedAt: externalRef.externalUpdatedAt })
      .from(externalRef)
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, "task"), eq(externalRef.externalId, task.id)))
      .limit(1);
    const { assigneeId, extraAssigneeIds } = taskPeople(task.assignees.map((a) => this.member(a)));
    // ADR 024: the creator is always "Verantwortlich"; the source's people field adds more, groups follow the source.
    const creator = task.creator ? this.member(task.creator) : null;
    const groupIds = await this.groupsFor(task);
    const labels = taskLabels(task);
    // Timing (ADR 022): the rule is written with the task, the key date is linked after the run (linkTimings).
    const timing = timingOf(task.customFields);
    const timingSet = timing.present ? { timingRule: timing.rule } : {};
    const refPatch = { externalParentId: task.parentId, externalUpdatedAt: task.updatedAt, url: task.url?.slice(0, 500) ?? null, pendingDetail: true, ...(timing.present ? { externalAnchorId: timing.anchorExternalId } : {}) };

    if (ref) {
      if (this.options.createOnly) return "unchanged";
      const unchanged = Boolean(ref.externalUpdatedAt && task.updatedAt && ref.externalUpdatedAt.getTime() >= task.updatedAt.getTime());
      if (unchanged && !this.options.refreshPeople) return "unchanged";
      const [cur] = await db
        .select({ id: ticket.id, projectId: ticket.projectId, statusId: ticket.statusId, assigneeId: ticket.assigneeId, dueAt: ticket.dueAt, completedAt: ticket.completedAt, createdBy: ticket.createdBy, description: ticket.description, owner: project.ownerUserId })
        .from(ticket)
        .innerJoin(project, eq(project.id, ticket.projectId))
        .where(and(eq(ticket.id, ref.localId), eq(ticket.workspaceId, this.ws)))
        .limit(1);
      if (!cur) {
        if (!unchanged) await db.update(externalRef).set({ ...refPatch, pendingDetail: false }).where(eq(externalRef.id, ref.id));
        return "unchanged";
      }
      if (unchanged) return this.refreshPeople(cur, task, fields.items, creator, groupIds);
      // A task moved to another space stays in its project (moving tickets renumbers them).
      const st = await this.statusFor(cur.projectId, task.status);
      const wasDone = (await this.statusesOf(cur.projectId)).find((s) => s.id === cur.statusId)?.category === "done";
      const labelIds = await this.labelIds(labels);
      // A task moved to another list follows; a list deleted here keeps the task where it is.
      const listId = await this.listFor(cur.projectId, task);
      const values = await this.fieldValuesFor(cur.projectId, task);
      // Checklist: items missing here are added (older imports kept only 5), the rest stays in the description.
      const localItems = await db
        .select({ id: subtask.id, title: subtask.title, done: subtask.done, sort: subtask.sort })
        .from(subtask)
        .where(and(eq(subtask.ticketId, cur.id), eq(subtask.workspaceId, this.ws)))
        .orderBy(asc(subtask.sort));
      const checklist = mergeChecklist(localItems, fields.items, MAX_SUBTASKS);
      // A private list (ADR 023) never gets groups or other people from the source.
      const shared = !cur.owner;
      const before = this.options.notify && shared ? await this.peopleOf(cur.id, cur.assigneeId) : null;
      const fieldChanges = before ? await this.fieldChanges(cur.id, values) : [];
      await db.transaction(async (tx) => {
        await tx
          .update(ticket)
          .set({
            ...(listId ? { listId } : {}),
            ...timingSet,
            ...(creator && creator !== cur.createdBy && shared ? { createdBy: creator } : {}),
            title: fields.title,
            description: foldChecklist(task.description, checklist.overflow, this.sourceName),
            statusId: st.id,
            priority: fields.priority,
            assigneeId,
            startAt: dueDateToTimestamp(fields.startDate),
            dueAt: dueDateToTimestamp(fields.dueDate),
            completedAt: st.category === "done" ? (wasDone && cur.completedAt ? cur.completedAt : (task.doneAt ?? new Date())) : null,
          })
          .where(and(eq(ticket.id, cur.id), eq(ticket.workspaceId, this.ws)));
        // People follow the source like the main assignee does (ADR 009).
        await tx.delete(ticketAssignee).where(and(eq(ticketAssignee.ticketId, cur.id), eq(ticketAssignee.workspaceId, this.ws)));
        if (extraAssigneeIds.length) await tx.insert(ticketAssignee).values(extraAssigneeIds.map((userId) => ({ ticketId: cur.id, workspaceId: this.ws, userId })));
        // Labels from the source are added; labels set by hand are never removed.
        if (labelIds.length) await tx.insert(ticketLabel).values(labelIds.map((labelId) => ({ ticketId: cur.id, labelId, workspaceId: this.ws }))).onConflictDoNothing();
        await writeFieldValues(tx, this.ws, cur.id, values);
        if (shared) await this.writePeople(tx, cur.id, task, creator ?? cur.createdBy, groupIds);
        for (const item of checklist.setDone) await tx.update(subtask).set({ done: item.done }).where(and(eq(subtask.id, item.id), eq(subtask.workspaceId, this.ws)));
        await this.appendChecklist(tx, cur.id, localItems.at(-1)?.sort ?? null, checklist.add);
        await tx.update(externalRef).set(refPatch).where(eq(externalRef.id, ref.id));
        if (before) {
          const people = [assigneeId, ...extraAssigneeIds];
          await this.notifyPeople(tx, cur.id, people.filter((u) => u && !before.has(u ?? "")), "assigned", {});
          if (st.id !== cur.statusId) await this.notifyPeople(tx, cur.id, [...people, creator ?? cur.createdBy], "status", { to: st.name });
          const due = dueDateToTimestamp(fields.dueDate);
          if ((due?.getTime() ?? null) !== (cur.dueAt?.getTime() ?? null)) await this.notifyPeople(tx, cur.id, people, "due_changed", { due: fields.dueDate ?? null });
          for (const c of fieldChanges) await this.notifyPeople(tx, cur.id, [...people, creator ?? cur.createdBy], "field", c);
        }
      });
      return "updated";
    }

    const projectId = await this.projectFor(task.spaceId);
    const st = await this.statusFor(projectId, task.status);
    const labelIds = await this.labelIds(labels);
    const listId = await this.listFor(projectId, task);
    const values = await this.fieldValuesFor(projectId, task);
    const sort = keyBetween(null, await this.topSort(projectId));
    await db.transaction(async (tx) => {
      const number = await nextTicketNumber(tx, projectId);
      const [created] = await tx
        .insert(ticket)
        .values({
          workspaceId: this.ws,
          projectId,
          number,
          listId,
          ...timingSet,
          title: fields.title,
          description: fields.description,
          statusId: st.id,
          priority: fields.priority,
          assigneeId,
          startAt: dueDateToTimestamp(fields.startDate),
          dueAt: dueDateToTimestamp(fields.dueDate),
          sort,
          createdBy: creator ?? this.actorId,
          createdAt: task.createdAt ?? undefined,
          completedAt: st.category === "done" ? (task.doneAt ?? new Date()) : null,
        })
        .returning({ id: ticket.id });
      const id = created!.id;
      if (labelIds.length) await tx.insert(ticketLabel).values(labelIds.map((labelId) => ({ ticketId: id, labelId, workspaceId: this.ws })));
      await writeFieldValues(tx, this.ws, id, values);
      if (extraAssigneeIds.length) await tx.insert(ticketAssignee).values(extraAssigneeIds.map((userId) => ({ ticketId: id, workspaceId: this.ws, userId })));
      const responsibles = this.responsiblesFor(task, creator ?? this.actorId);
      if (responsibles.length) await tx.insert(ticketResponsible).values(responsibles.map((userId) => ({ ticketId: id, workspaceId: this.ws, userId })));
      if (groupIds.length) await tx.insert(ticketGroupAssignee).values(groupIds.map((groupId) => ({ ticketId: id, workspaceId: this.ws, groupId })));
      if (fields.checklist.length) {
        await tx.insert(subtask).values(fields.checklist.map((c, i) => ({ workspaceId: this.ws, ticketId: id, title: c.title, done: c.done, sort: initialSortKey(i) })));
      }
      await tx.insert(activity).values({ workspaceId: this.ws, ticketId: id, actorId: this.actorId, type: "imported", payload: { source: this.sourceName, ref: task.ref }, via: "api" });
      await tx.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "task", externalId: task.id, localId: id, ...refPatch });
    });
    this.tops.set(projectId, sort);
    return "created";
  }

  /** Field values the sync is about to change, as name and new text (for the inbox, "Andere"). */
  private async fieldChanges(ticketId: string, values: Map<string, FieldValue | null>): Promise<Array<{ field: string; to: string | null }>> {
    if (values.size === 0) return [];
    const current = await db
      .select({ fieldId: ticketFieldValue.fieldId, value: ticketFieldValue.value })
      .from(ticketFieldValue)
      .where(and(eq(ticketFieldValue.ticketId, ticketId), eq(ticketFieldValue.workspaceId, this.ws), inArray(ticketFieldValue.fieldId, [...values.keys()])));
    const defs = new Map([...(await this.fieldMap()).values()].map((f) => [f.id, f]));
    const changed = [...values].filter(([id, v]) => JSON.stringify(current.find((c) => c.fieldId === id)?.value ?? null) !== JSON.stringify(v ?? null));
    const people = changed.flatMap(([, v]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []));
    const names = people.length ? new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people))).map((u) => [u.id, u.name])) : new Map<string, string>();
    return changed.flatMap(([id, v]) => {
      const def = defs.get(id);
      return def ? [{ field: def.name, to: v === null ? null : fieldValueText(def, v, (u) => names.get(u) ?? "?") }] : [];
    });
  }

  /** Main and further assignees of a ticket before the sync changes them. */
  private async peopleOf(ticketId: string, assigneeId: string | null): Promise<Set<string>> {
    const rows = await db.select({ userId: ticketAssignee.userId }).from(ticketAssignee).where(and(eq(ticketAssignee.ticketId, ticketId), eq(ticketAssignee.workspaceId, this.ws)));
    return new Set([assigneeId, ...rows.map((r) => r.userId)].filter((u): u is string => Boolean(u)));
  }

  /**
   * Inbox entries for a change made in the source. Who made it the task does not tell, so there is
   * no actor; `source` names the tool instead ("ClickUp hat den Status … gesetzt"). Active members
   * only, never the stand-in for people without an account (ADR 021).
   */
  private async notifyPeople(tx: Tx, ticketId: string, userIds: Array<string | null | undefined>, type: "assigned" | "status" | "due_changed" | "field", payload: Record<string, unknown>) {
    const targets = [...new Set(userIds.filter((u): u is string => typeof u === "string" && u !== this.fallback && this.activeMembers.has(u)))];
    if (targets.length === 0) return;
    await tx.insert(notification).values(targets.map((userId) => ({ userId, workspaceId: this.ws, ticketId, actorId: null, type, payload: { ...payload, source: this.sourceName } })));
  }

  /** Responsible people (only when the source has the field) and groups follow the source (ADR 024). */
  private async writePeople(tx: Tx, ticketId: string, task: ExternalTask, author: string | null, groupIds: string[]) {
    if (task.customFields.some(isResponsibleField)) {
      await tx.delete(ticketResponsible).where(and(eq(ticketResponsible.ticketId, ticketId), eq(ticketResponsible.workspaceId, this.ws)));
      const responsibles = this.responsiblesFor(task, author);
      if (responsibles.length) await tx.insert(ticketResponsible).values(responsibles.map((userId) => ({ ticketId, workspaceId: this.ws, userId })));
    }
    await tx.delete(ticketGroupAssignee).where(and(eq(ticketGroupAssignee.ticketId, ticketId), eq(ticketGroupAssignee.workspaceId, this.ws)));
    if (groupIds.length) await tx.insert(ticketGroupAssignee).values(groupIds.map((groupId) => ({ ticketId, workspaceId: this.ws, groupId })));
  }

  private async appendChecklist(tx: Tx, ticketId: string, lastSort: string | null, items: Array<{ title: string; done: boolean }>) {
    let last = lastSort;
    for (const item of items) {
      last = keyBetween(last, null);
      await tx.insert(subtask).values({ workspaceId: this.ws, ticketId, title: item.title, done: item.done, sort: last });
    }
  }

  /**
   * One-off after ADR 024 (config.refreshPeople): a task unchanged in the source keeps everything
   * people edited here – only the creator, the responsible people, the groups and the checklist items
   * that did not fit before (5-item limit) are brought in. The generated "Weitere Checklisten-Punkte"
   * block of the description is rebuilt from what still does not fit; other descriptions stay.
   */
  private async refreshPeople(
    cur: { id: string; createdBy: string | null; description: string | null; owner: string | null },
    task: ExternalTask,
    items: Array<{ title: string; done: boolean }>,
    creator: string | null,
    groupIds: string[],
  ): Promise<UpsertResult> {
    const localItems = await db
      .select({ id: subtask.id, title: subtask.title, done: subtask.done, sort: subtask.sort })
      .from(subtask)
      .where(and(eq(subtask.ticketId, cur.id), eq(subtask.workspaceId, this.ws)))
      .orderBy(asc(subtask.sort));
    const checklist = mergeChecklist(localItems, items, MAX_SUBTASKS);
    const folded = cur.description?.includes(`**Weitere Checklisten-Punkte (aus ${this.sourceName}):**`) ?? false;
    const shared = !cur.owner;
    await db.transaction(async (tx) => {
      const set = {
        ...(creator && creator !== cur.createdBy && shared ? { createdBy: creator } : {}),
        ...(folded ? { description: foldChecklist(task.description, checklist.overflow, this.sourceName) } : {}),
      };
      if (Object.keys(set).length) await tx.update(ticket).set(set).where(and(eq(ticket.id, cur.id), eq(ticket.workspaceId, this.ws)));
      if (shared) await this.writePeople(tx, cur.id, task, creator ?? cur.createdBy, groupIds);
      await this.appendChecklist(tx, cur.id, localItems.at(-1)?.sort ?? null, checklist.add);
    });
    return "updated";
  }

  /**
   * Brings parent links in line with the source (see desiredParents). First detaches what moved,
   * then attaches – so a ticket never has to become a subtask while it still has subtasks. Parents
   * set by hand on tickets the source has no parent for (e.g. under a local epic) stay.
   * Returns how many tickets could not be placed (hierarchy rules, e.g. the parent was made an epic).
   */
  async linkHierarchy(): Promise<number> {
    const rows = await db
      .select({ externalId: externalRef.externalId, externalParentId: externalRef.externalParentId, localId: externalRef.localId, projectId: ticket.projectId, type: ticket.type, parentId: ticket.parentId })
      .from(externalRef)
      .innerJoin(ticket, and(eq(ticket.id, externalRef.localId), eq(ticket.workspaceId, externalRef.workspaceId)))
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task")));
    const desired = desiredParents(rows);
    const synced = new Set(rows.map((r) => r.localId));
    let unplaced = 0;
    const where = (id: string) => and(eq(ticket.id, id), eq(ticket.workspaceId, this.ws));

    for (const r of rows) {
      const want = desired.get(r.localId) ?? null;
      if (!r.parentId || r.parentId === want || (!want && !synced.has(r.parentId))) continue;
      try {
        await db.update(ticket).set({ parentId: null, type: r.type === "subtask" ? "task" : r.type }).where(where(r.localId));
        r.parentId = null;
        if (r.type === "subtask") r.type = "task";
      } catch (e) {
        unplaced++;
        console.warn("integration sync: detach failed", { integrationId: this.integ.id, code: errorCode(e) });
      }
    }
    for (const r of rows) {
      const want = desired.get(r.localId) ?? null;
      if (!want || r.parentId === want) continue;
      try {
        await db.update(ticket).set({ parentId: want, type: "subtask" }).where(where(r.localId));
      } catch (e) {
        unplaced++;
        console.warn("integration sync: link failed", { integrationId: this.integ.id, code: errorCode(e) });
      }
    }
    await this.linkTimings();
    return unplaced;
  }

  /**
   * Key dates of synced tasks (ADR 022). The source's "Timing" relation wins; without one, the key
   * date is the task of the same folder the rule names ("2 Tage vor Magazin Druck" → "Magazin
   * Druck"), preferring a list called "Timings" – in ClickUp most tasks only have the text. A key date
   * the rule still names stays (also one set by hand). Dates are not recomputed: they come from the source.
   */
  async linkTimings(): Promise<number> {
    const rows = await db
      .select({ localId: externalRef.localId, anchorExt: externalRef.externalAnchorId, projectId: ticket.projectId, listId: ticket.listId, rule: ticket.timingRule, anchorId: ticket.timingAnchorId })
      .from(externalRef)
      .innerJoin(ticket, and(eq(ticket.id, externalRef.localId), eq(ticket.workspaceId, externalRef.workspaceId)))
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task"), or(isNotNull(externalRef.externalAnchorId), isNotNull(ticket.timingRule))));
    if (!rows.length) return 0;
    const extIds = [...new Set(rows.map((r) => r.anchorExt).filter((x): x is string => Boolean(x)))];
    const byExt = new Map<string, string>();
    for (let i = 0; i < extIds.length; i += 1000) {
      const part = await db
        .select({ externalId: externalRef.externalId, localId: externalRef.localId })
        .from(externalRef)
        .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, "task"), inArray(externalRef.externalId, extIds.slice(i, i + 1000))));
      for (const p of part) byExt.set(p.externalId, p.localId);
    }
    // Tasks per folder of the involved spaces, for key dates named in the rule.
    const projects = [...new Set(rows.map((r) => r.projectId))];
    const tasks = await db
      .select({ id: ticket.id, projectId: ticket.projectId, title: ticket.title, folderId: taskList.folderId, listName: taskList.name, anchorId: ticket.timingAnchorId })
      .from(ticket)
      .innerJoin(taskList, eq(taskList.id, ticket.listId))
      .where(and(eq(ticket.workspaceId, this.ws), inArray(ticket.projectId, projects)));
    const folderOf = new Map(tasks.map((t) => [t.id, t.folderId]));
    const projectOf = new Map(tasks.map((t) => [t.id, t.projectId]));
    let linked = 0;
    for (const r of rows) {
      let want: string | null | undefined = r.anchorExt ? byExt.get(r.anchorExt) : undefined;
      if (want && projectOf.get(want) !== undefined && projectOf.get(want) !== r.projectId) want = undefined;
      const current = r.anchorId ? tasks.find((t) => t.id === r.anchorId) : undefined;
      if (!want && r.rule && !(current && namesAnchor(r.rule, current.title))) {
        const folder = folderOf.get(r.localId);
        const named = tasks.filter((t) => t.id !== r.localId && t.folderId && t.folderId === folder && t.anchorId !== r.localId && namesAnchor(r.rule!, t.title));
        named.sort((a, b) => Number(/timing/i.test(b.listName)) - Number(/timing/i.test(a.listName)) || b.title.length - a.title.length);
        want = named[0]?.id;
      }
      if (!want || want === r.anchorId || want === r.localId) continue;
      try {
        await db.update(ticket).set({ timingAnchorId: want }).where(and(eq(ticket.id, r.localId), eq(ticket.workspaceId, this.ws)));
        linked++;
      } catch (e) {
        console.warn("integration sync: timing link failed", { integrationId: this.integ.id, code: errorCode(e) });
      }
    }
    return linked;
  }

  /**
   * A task deleted in the source (webhook): read-only sync and "deleted stays deleted" both say the
   * ticket is kept – it gets the label DELETED_LABEL so people see it and can delete it themselves.
   * Idempotent; false when the task never became a ticket here (or the ticket is gone).
   */
  async markDeleted(externalId: string): Promise<boolean> {
    const [row] = await db
      .select({ ticketId: ticket.id, projectId: ticket.projectId })
      .from(externalRef)
      .innerJoin(ticket, and(eq(ticket.id, externalRef.localId), eq(ticket.workspaceId, externalRef.workspaceId)))
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task"), eq(externalRef.externalId, externalId)))
      .limit(1);
    if (!row) return false;
    const [labelId] = await this.labelIds([deletedLabel(this.sourceName)]);
    if (labelId) await db.insert(ticketLabel).values({ ticketId: row.ticketId, labelId, workspaceId: this.ws }).onConflictDoNothing();
    return true;
  }

  /** A comment event: fetch the task's comments in the next comment phase. */
  async requestComments(externalId: string) {
    await db
      .update(externalRef)
      .set({ pendingDetail: true })
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task"), eq(externalRef.externalId, externalId)));
  }

  /** Tasks whose comments are still to be fetched (second phase). */
  async pendingCommentTasks(limit: number): Promise<Array<{ refId: string; externalId: string; ticketId: string }>> {
    const rows = await db
      .select({ refId: externalRef.id, externalId: externalRef.externalId, ticketId: externalRef.localId })
      .from(externalRef)
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task"), eq(externalRef.pendingDetail, true)))
      .limit(limit);
    return rows;
  }

  /**
   * Import path: creates the ticket (see upsertTask) and adds the comments that came with the task
   * (CSV). Comments are added for existing tickets too – idempotent, and matched against the ones
   * already there (see saveComments) – but only a ticket created here gives up its pending flag.
   */
  async importTask(task: ExternalTask, comments: ExternalComment[]): Promise<{ result: UpsertResult; comments: number }> {
    const result = await this.upsertTask(task);
    if (result === "skipped" || !comments.length) return { result, comments: 0 };
    const [ref] = await db
      .select({ id: externalRef.id, localId: externalRef.localId })
      .from(externalRef)
      .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.workspaceId, this.ws), eq(externalRef.entityType, "task"), eq(externalRef.externalId, task.id)))
      .limit(1);
    if (!ref) return { result, comments: 0 };
    return { result, comments: await this.saveComments({ refId: ref.id, ticketId: ref.localId }, comments, { clearPending: result === "created" }) };
  }

  /**
   * Copies files of a task not seen before into the file store (ADR 021), idempotent via external_ref.
   * The uploader is the person's member (or the stand-in). Files the store refuses for good (type,
   * size, 100 per task) are remembered as skipped, so they are not fetched again; a full disk stops.
   */
  async saveAttachments(task: AttachmentSaver, files: ExternalAttachment[], download: (f: ExternalAttachment) => Promise<ReadableStream<Uint8Array>>): Promise<number> {
    if (!files.length) return 0;
    const known = new Set(
      (
        await db
          .select({ externalId: externalRef.externalId })
          .from(externalRef)
          .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, "attachment"), inArray(externalRef.externalId, files.map((f) => f.id.slice(0, 100)))))
      ).map((r) => r.externalId),
    );
    let added = 0;
    for (const f of files) {
      const externalId = f.id.slice(0, 100);
      if (known.has(externalId)) continue;
      const remember = (localId: string) => db.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "attachment", externalId, localId, externalUpdatedAt: f.createdAt }).onConflictDoNothing();
      if (f.bytes !== null && f.bytes > MAX_FILE_BYTES) {
        await remember(task.ticketId);
        continue;
      }
      const uploader = this.member(f.author) ?? this.actorId;
      try {
        const row = await createAttachment({ userId: uploader, workspaceId: this.ws, via: "api" }, task.ticketId, { stream: await download(f), fileName: f.name });
        await remember(row.id);
        added++;
      } catch (e) {
        if (e instanceof PartError && e.code === "disk_full") throw e;
        if (e instanceof PartError && e.code !== "not_found") {
          // type_not_allowed, too_large, max_attachments: will not change on the next run.
          await remember(task.ticketId);
          continue;
        }
        if (e instanceof ConnectorError && e.code === "not_found") {
          await remember(task.ticketId);
          continue;
        }
        throw e;
      }
    }
    return added;
  }

  /**
   * Adds comments not seen before (idempotent via external_ref) and clears the task's pending flag.
   * A comment that is already on the ticket from the other way in (CSV export ↔ API: different ids,
   * same text within two minutes) is linked instead of added twice.
   */
  async saveComments(task: { refId: string; ticketId: string }, comments: ExternalComment[], options: { clearPending?: boolean } = {}): Promise<number> {
    const [exists] = await db.select({ id: ticket.id }).from(ticket).where(and(eq(ticket.id, task.ticketId), eq(ticket.workspaceId, this.ws))).limit(1);
    const withText = comments.filter((c) => c.body);
    let added = 0;
    if (exists && withText.length) {
      const known = new Set(
        (
          await db
            .select({ externalId: externalRef.externalId })
            .from(externalRef)
            .where(and(eq(externalRef.integrationId, this.integ.id), eq(externalRef.entityType, "comment"), inArray(externalRef.externalId, withText.map((c) => c.id))))
        ).map((r) => r.externalId),
      );
      const unseen = withText.filter((c) => !known.has(c.id)).sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
      const existing = unseen.length
        ? await db
            .select({ id: comment.id, body: comment.body, createdAt: comment.createdAt })
            .from(comment)
            .where(and(eq(comment.ticketId, task.ticketId), eq(comment.workspaceId, this.ws)))
        : [];
      const twins = existing.map((e) => ({ id: e.id, at: e.createdAt.getTime(), text: commentKey(e.body.replace(IMPORTED_PREFIX, "")), used: false }));
      const adopt: Array<{ comment: ExternalComment; localId: string }> = [];
      const fresh = unseen.filter((c) => {
        const text = commentKey(c.body);
        const twin = twins.find((t) => !t.used && t.text === text && (!c.createdAt || Math.abs(t.at - c.createdAt.getTime()) <= TWIN_WINDOW_MS));
        if (!twin) return true;
        twin.used = true;
        adopt.push({ comment: c, localId: twin.id });
        return false;
      });
      if (adopt.length) {
        await db
          .insert(externalRef)
          .values(adopt.map((a) => ({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "comment", externalId: a.comment.id, localId: a.localId, externalUpdatedAt: a.comment.createdAt })))
          .onConflictDoNothing();
      }
      if (fresh.length) {
        await db.transaction(async (tx) => {
          for (const c of fresh) {
            const authorId = this.member(c.author);
            // The original name stays visible when the comment is not under that person's own account.
            const by = c.author && (!authorId || authorId === this.fallback) ? ` – ${c.author.name}` : "";
            const body = cutText(`_Aus ${this.sourceName} übernommen${by}_\n\n${c.body}`, MAX_COMMENT);
            const [row] = await tx
              .insert(comment)
              .values({ workspaceId: this.ws, ticketId: task.ticketId, authorId: authorId ?? this.actorId, body, createdAt: c.createdAt ?? undefined })
              .returning({ id: comment.id });
            await tx.insert(externalRef).values({ workspaceId: this.ws, integrationId: this.integ.id, entityType: "comment", externalId: c.id, localId: row!.id, externalUpdatedAt: c.createdAt });
          }
        });
        added = fresh.length;
      }
    }
    if (options.clearPending !== false) await db.update(externalRef).set({ pendingDetail: false }).where(and(eq(externalRef.id, task.refId), eq(externalRef.workspaceId, this.ws)));
    return added;
  }
}

/** Files of tasks (ADR 021): what is already here or was skipped for good, keyed by source id. */
export type AttachmentSaver = { refId: string; ticketId: string };

/** Label of tickets whose task was deleted in the source ("In ClickUp gelöscht"); stays German like the other source labels. */
export const deletedLabel = (sourceName: string) => `In ${sourceName} gelöscht`;

/** Marker the writer puts in front of every imported comment ("_Aus ClickUp übernommen – Name_"). */
const IMPORTED_PREFIX = /^_Aus .{1,60}? übernommen[^\n]*_\n\n/;
const TWIN_WINDOW_MS = 2 * 60_000;

/** Comparable text of a comment: whitespace collapsed, first 300 characters (bodies may be cut). */
function commentKey(body: string): string {
  return body.replace(/\s+/g, " ").trim().slice(0, 300).toLowerCase();
}

function cutText(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

/** Postgres/driver error → short code for logs (never values or row contents). */
export function errorCode(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { code?: unknown; constraint_name?: unknown; message?: unknown; cause?: unknown };
    const hierarchy = /ticket_hierarchy:\w+/.exec(`${String(o.message ?? "")} ${String((o.cause as { message?: unknown } | undefined)?.message ?? "")}`)?.[0];
    if (hierarchy) return hierarchy;
    if (typeof o.code === "string") return `${o.code}${typeof o.constraint_name === "string" ? `:${o.constraint_name}` : ""}`;
    if (o.cause) return errorCode(o.cause);
    if (e instanceof Error) return e.message.slice(0, 80);
  }
  return "unknown";
}
