import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { externalRef, project, taskList } from "@/db/schema";
import type { SyncIntegration } from "@/db/queries/integration-sync";
import type { ViewColumns } from "@/lib/view-columns";

// Columns of the source's list views (feedback 2026-12-01): for every list and space that came from
// the source, the sync reads which columns its list view shows and stores them on the list or space
// (`view_columns`). Read again once a day, so a column changed in ClickUp follows during the
// parallel phase. Scoped to the integration's workspace.

/** A view is read again after this long. */
export const VIEW_REFRESH_MS = 24 * 60 * 60_000;

export type PendingView = { kind: "space" | "list"; externalId: string; localId: string };

/** Lists and spaces whose view columns were never read or are older than a day; never-read ones first. */
export async function pendingViews(integ: SyncIntegration, limit: number, now = new Date()): Promise<PendingView[]> {
  const stale = new Date(now.getTime() - VIEW_REFRESH_MS).toISOString();
  // Only real ids of the source: lists imported from a CSV carry a name key ("name:<hash>") instead.
  return db.execute<PendingView>(sql`
    select kind, external_id as "externalId", local_id as "localId" from (
      select 'list' as kind, r.external_id, r.local_id, l.view_columns->>'at' as at
      from external_ref r join task_list l on l.id = r.local_id and l.workspace_id = r.workspace_id
      where r.integration_id = ${integ.id} and r.workspace_id = ${integ.workspaceId} and r.entity_type = 'list' and r.external_id not like 'name:%'
      union all
      select 'space', r.external_id, r.local_id, p.view_columns->>'at'
      from external_ref r join project p on p.id = r.local_id and p.workspace_id = r.workspace_id
      where r.integration_id = ${integ.id} and r.workspace_id = ${integ.workspaceId} and r.entity_type = 'space' and r.external_id not like 'name:%'
    ) v
    where at is null or at < ${stale}
    order by at nulls first, kind, external_id
    limit ${limit}`);
}

/** Source field id → field here (same-named source fields share one field, ADR 017/018). */
export async function fieldRefMap(integ: SyncIntegration): Promise<Map<string, string>> {
  const rows = await db
    .select({ externalId: externalRef.externalId, localId: externalRef.localId })
    .from(externalRef)
    .where(and(eq(externalRef.integrationId, integ.id), eq(externalRef.workspaceId, integ.workspaceId), eq(externalRef.entityType, "field")));
  return new Map(rows.map((r) => [r.externalId, r.localId]));
}

/** Stores what the view shows; `columns` empty = the source has no list view there (the older settings apply). */
export async function saveViewColumns(integ: SyncIntegration, view: PendingView, value: Omit<ViewColumns, "at">, now = new Date()) {
  const stored: ViewColumns = { ...value, at: now.toISOString() };
  if (view.kind === "list") {
    await db.update(taskList).set({ viewColumns: stored }).where(and(eq(taskList.id, view.localId), eq(taskList.workspaceId, integ.workspaceId)));
  } else {
    await db.update(project).set({ viewColumns: stored }).where(and(eq(project.id, view.localId), eq(project.workspaceId, integ.workspaceId)));
  }
}
