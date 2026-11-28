"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { Button } from "@/components/ui/button";
import { Dropdown } from "@/components/ui/dropdown";
import { ChevronDown } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import type { FieldValue } from "@/lib/custom-fields";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { FieldInput } from "./custom-fields";
import { priorityKey } from "./list-model";
import { PriorityIcon, StatusSwatch } from "./pickers";
import { applyPatch, send, settle, ticketsKey, trackStatusChange, type StatusCategoryOf } from "./use-tickets";
import deExplorer from "@/lib/i18n/de/explorer";
import deBulk from "@/lib/i18n/de/bulk";
import deList from "@/lib/i18n/de/list";
import deLists from "@/lib/i18n/de/lists";
import dePriority from "@/lib/i18n/de/priority";
import deProject from "@/lib/i18n/de/project";

const MESSAGES = { bulk: deBulk, explorer: deExplorer, list: deList, lists: deLists, priority: dePriority, project: deProject };

// Loaded only once something is selected (next/dynamic in project-view), so all bulk actions and
// their requests live here (feedback 2026-11-27, Sprint 11b).

const trigger = "inline-flex h-8 items-center gap-1 rounded-[var(--radius-badge)] px-2.5 text-[13px] text-secondary hover:bg-hover hover:text-text aria-expanded:bg-hover";
const caret = <ChevronDown size={14} />;

export type BulkPatch = {
  statusId?: string;
  priority?: number;
  assigneeId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  listId?: string | null;
  fields?: Record<string, FieldValue | null>;
  addLabelId?: string;
  removeLabelId?: string;
  /** "Hinzufügen zu" (Sprint 12). */
  addListId?: string;
};

/** The optimistic view of a bulk patch on one task (tags are added to / removed from its own). */
function applyBulk(t: TicketRow, patch: BulkPatch): TicketRow {
  const { addLabelId, removeLabelId, addListId, ...rest } = patch;
  if (addListId) return addListId === t.listId ? t : { ...t, extraListIds: [...new Set([...t.extraListIds, addListId])] };
  if (addLabelId) return applyPatch(t, { labelIds: [...new Set([...t.labelIds, addLabelId])] });
  if (removeLabelId) return applyPatch(t, { labelIds: t.labelIds.filter((l) => l !== removeLabelId) });
  return applyPatch(t, rest);
}

function useBulkActions(workspaceId: string, projectId: string, categoryOf?: StatusCategoryOf) {
  const t = useT(MESSAGES);
  const qc = useQueryClient();
  const toast = useToast();
  const key = ticketsKey(projectId);
  const url = `/api/w/${workspaceId}/tickets`;
  const failed = (error: Error, context?: { previous?: TicketRow[] }) => {
    if (context?.previous) qc.setQueryData(key, context.previous);
    toast({ message: error.message || t.explorer.saveFailed, tone: "error" });
  };
  const update = useMutation({
    mutationKey: ["tickets", projectId],
    mutationFn: ({ ticketIds, patch }: { ticketIds: string[]; patch: BulkPatch }) => send<TicketRow[]>("PATCH", url, { ticketIds, patch }),
    onMutate: async ({ ticketIds, patch }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<TicketRow[]>(key);
      qc.setQueryData<TicketRow[]>(key, (list) => list?.map((x) => (ticketIds.includes(x.id) ? applyBulk(x, patch) : x)));
      return { previous };
    },
    onError: (error, _v, context) => failed(error, context),
    onSuccess: (rows, { patch }) => {
      const byId = new Map(rows.map((r) => [r.id, r]));
      qc.setQueryData<TicketRow[]>(key, (list) => list?.map((x) => byId.get(x.id) ?? x));
      toast({ message: t.bulk.bulkDone(rows.length), tone: "success" });
      trackStatusChange(patch.statusId, categoryOf);
    },
    onSettled: () => settle(qc, projectId),
  });
  const remove = useMutation({
    mutationKey: ["tickets", projectId],
    mutationFn: (ticketIds: string[]) => send<{ deleted: string[] }>("DELETE", url, { ticketIds }),
    onMutate: async (ticketIds) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<TicketRow[]>(key);
      // Subtasks of a deleted task go with it.
      qc.setQueryData<TicketRow[]>(key, (list) => list?.filter((x) => !ticketIds.includes(x.id) && !(x.parentId && ticketIds.includes(x.parentId))));
      return { previous };
    },
    onError: (error, _v, context) => failed(error, context),
    onSuccess: ({ deleted }) => toast({ message: t.bulk.bulkDeleted(deleted.length), tone: "success" }),
    onSettled: () => settle(qc, projectId),
  });
  const duplicate = useMutation({
    mutationKey: ["tickets", projectId],
    mutationFn: (ticketIds: string[]) => send<TicketRow[]>("POST", url, { action: "duplicate", ticketIds }),
    onError: (error) => failed(error),
    onSuccess: (rows) => {
      qc.setQueryData<TicketRow[]>(key, (list) => (list ? [...list, ...rows] : list));
      toast({ message: t.bulk.bulkDuplicated(rows.length), tone: "success" });
    },
    onSettled: () => settle(qc, projectId),
  });
  const merge = useMutation({
    mutationKey: ["tickets", projectId],
    mutationFn: ({ targetId, ticketIds }: { targetId: string; ticketIds: string[] }) => send<TicketRow>("POST", url, { action: "merge", targetId, ticketIds }),
    onError: (error) => failed(error),
    onSuccess: (row, { ticketIds }) => {
      qc.setQueryData<TicketRow[]>(key, (list) => list?.filter((x) => !ticketIds.includes(x.id) || x.id === row.id).map((x) => (x.id === row.id ? row : x)));
      toast({ message: t.bulk.bulkMerged(ticketIds.filter((id) => id !== row.id).length), tone: "success" });
    },
    onSettled: () => settle(qc, projectId),
  });
  return { update, remove, duplicate, merge };
}

/** A small panel above the bar (the bar sits at the bottom of the window). */
function Popover({ label, open, onOpen, children }: { label: ReactNode; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className={trigger}>
        {label}
        {caret}
      </button>
      {open ? (
        <div
          className="absolute bottom-full left-0 mb-2 flex w-64 flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface p-3 shadow-float"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onOpen(false);
            }
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function BulkBar({ ids, workspaceId, categoryOf, onClear }: { ids: string[]; workspaceId: string; categoryOf?: StatusCategoryOf; onClear: () => void }) {
  const t = useT(MESSAGES);
  const { project, statuses, members, labels, lists, fields } = useProjectInfo();
  const { update, remove, duplicate, merge } = useBulkActions(workspaceId, project.id, categoryOf);
  const qc = useQueryClient();
  const [panel, setPanel] = useState<"due" | "field" | "delete" | "merge" | null>(null);
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const [fieldId, setFieldId] = useState<string | null>(null);
  // A text input also saves when it unmounts with a draft; apply a field value only once.
  const fieldSent = useRef(false);
  if (ids.length === 0) return null;
  const apply = (patch: BulkPatch) => {
    update.mutate({ ticketIds: ids, patch });
    onClear();
  };
  const selectedTickets = (qc.getQueryData<TicketRow[]>(ticketsKey(project.id)) ?? []).filter((x) => ids.includes(x.id));
  const usedLabels = labels.filter((l) => selectedTickets.some((x) => x.labelIds.includes(l.id)));
  const field = fields.find((f) => f.id === fieldId);
  const toggle = (p: typeof panel) => (open: boolean) => setPanel(open ? p : null);

  return (
    <div role="region" aria-label={t.bulk.bulkRegion} className="fixed bottom-6 left-1/2 z-30 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-[var(--radius-card)] border border-border bg-surface px-3 py-1.5 shadow-float">
      <span className="mr-2 text-[13px] font-semibold" aria-live="polite">{t.list.selected(ids.length)}</span>
      {panel === "delete" ? (
        <>
          <span className="text-[13px]">{t.bulk.bulkDeleteConfirm(ids.length)}</span>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              remove.mutate(ids);
              onClear();
            }}
          >
            {t.bulk.bulkDelete}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPanel(null)}>{t.list.cancel}</Button>
        </>
      ) : (
        <>
          <Dropdown triggerClassName={trigger} trigger={<>{t.project.colStatus}{caret}</>} items={statuses.map((s) => ({ label: s.name, icon: <StatusSwatch status={s} />, onSelect: () => apply({ statusId: s.id }) }))} />
          <Dropdown triggerClassName={trigger} trigger={<>{t.project.colPriority}{caret}</>} items={[4, 3, 2, 1, 0].map((p) => ({ label: t.priority[priorityKey(p)], icon: <PriorityIcon priority={p} />, onSelect: () => apply({ priority: p }) }))} />
          <Dropdown
            triggerClassName={trigger}
            trigger={<>{t.list.colAssignee}{caret}</>}
            items={[...members.map((m) => ({ label: m.name, onSelect: () => apply({ assigneeId: m.id }) })), { label: t.list.unassigned, onSelect: () => apply({ assigneeId: null }) }]}
          />
          <Popover label={t.bulk.bulkDates} open={panel === "due"} onOpen={toggle("due")}>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t.bulk.bulkStartLabel}
              <input
                type="date"
                autoFocus
                onChange={(e) => {
                  if (e.target.value) apply({ startDate: e.target.value });
                }}
                className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm text-text"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t.bulk.bulkDueLabel}
              <input
                type="date"
                onChange={(e) => {
                  if (e.target.value) apply({ dueDate: e.target.value });
                }}
                className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm text-text"
              />
            </label>
            <Button variant="ghost" size="sm" onClick={() => apply({ dueDate: null })}>{t.bulk.bulkDueClear}</Button>
          </Popover>
          {labels.length > 0 ? (
            <Dropdown triggerClassName={trigger} trigger={<>{t.bulk.bulkAddLabel}{caret}</>} items={labels.map((l) => ({ label: l.name, icon: <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: l.color }} />, onSelect: () => apply({ addLabelId: l.id }) }))} />
          ) : null}
          {usedLabels.length > 0 ? (
            <Dropdown triggerClassName={trigger} trigger={<>{t.bulk.bulkRemoveLabel}{caret}</>} items={usedLabels.map((l) => ({ label: l.name, icon: <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: l.color }} />, onSelect: () => apply({ removeLabelId: l.id }) }))} />
          ) : null}
          {lists.length > 0 ? (
            <Dropdown
              triggerClassName={trigger}
              trigger={<>{t.bulk.bulkAddToList}{caret}</>}
              items={lists.map((l) => ({ label: l.name, onSelect: () => apply({ addListId: l.id }) }))}
            />
          ) : null}
          {selectedTickets.length > 1 ? (
            <Popover label={t.bulk.bulkMerge} open={panel === "merge"} onOpen={toggle("merge")}>
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 text-xs text-muted">{t.bulk.bulkMergeTarget}</legend>
                {selectedTickets.map((x) => (
                  <label key={x.id} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="merge-target" checked={mergeTarget === x.id} onChange={() => setMergeTarget(x.id)} className="size-4 accent-[var(--accent)]" />
                    <span className="font-mono text-xs text-muted">{project.key}-{x.number}</span>
                    <span className="truncate">{x.title}</span>
                  </label>
                ))}
              </fieldset>
              <Button
                variant="primary"
                size="sm"
                disabled={!mergeTarget}
                onClick={() => {
                  if (!mergeTarget) return;
                  merge.mutate({ targetId: mergeTarget, ticketIds: ids.filter((id) => id !== mergeTarget) });
                  onClear();
                }}
              >
                {t.bulk.bulkMerge}
              </Button>
            </Popover>
          ) : null}
          {lists.length > 0 ? (
            <Dropdown
              triggerClassName={trigger}
              trigger={<>{t.bulk.bulkMove}{caret}</>}
              items={[...lists.map((l) => ({ label: l.name, onSelect: () => apply({ listId: l.id }) })), { label: t.lists.noList, onSelect: () => apply({ listId: null }) }]}
            />
          ) : null}
          {fields.length > 0 ? (
            <Popover label={t.bulk.bulkField} open={panel === "field"} onOpen={toggle("field")}>
              <select
                autoFocus
                value={fieldId ?? ""}
                aria-label={t.bulk.bulkFieldChoose}
                onChange={(e) => setFieldId(e.target.value || null)}
                className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm"
              >
                <option value="">{t.bulk.bulkFieldChoose}</option>
                {fields.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
              {field ? (
                <FieldInput key={field.id} field={field} value={undefined} label={t.bulk.bulkFieldValue(field.name)} onSave={(value) => {
                    if (fieldSent.current) return;
                    fieldSent.current = true;
                    apply({ fields: { [field.id]: value } });
                  }} />
              ) : null}
            </Popover>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              duplicate.mutate(ids);
              onClear();
            }}
          >
            {t.bulk.bulkDuplicate}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPanel("delete")}>{t.bulk.bulkDelete}</Button>
          <Button variant="ghost" size="sm" onClick={onClear}>{t.list.clearSelection}</Button>
        </>
      )}
    </div>
  );
}
