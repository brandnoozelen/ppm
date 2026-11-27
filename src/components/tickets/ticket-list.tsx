"use client";

import dynamic from "next/dynamic";
import { Fragment, useState, type ReactNode } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { ChevronDown, ChevronRight, CommentIcon, Grip, Pencil, Plus } from "@/components/ui/icons";
import { keyForIndex } from "@/lib/fractional";
import { moveColumn, orderColumns, type ListLayout } from "@/lib/list-layout";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import type { TicketPatch } from "@/lib/validation/ticket";
import { useProjectInfo } from "./context";
import { ExtraAssigneeStack } from "./people-parts";
import type { ListColumn } from "./list-columns";
import type { FieldDef } from "@/lib/custom-fields";
import { dueBucket, type Group, type GroupBy } from "./list-model";
import { AssigneePicker, DueDateInput, PriorityPicker, StatusPicker } from "./pickers";
import { DueValue, PersonValue, PriorityValue, StatusLabel } from "./ticket-ui";
import { TicketMeta } from "./ticket-meta";
import { TypeIcon } from "./type-icon";
import deList from "@/lib/i18n/de/list";
import deMeta from "@/lib/i18n/de/meta";
import deProject from "@/lib/i18n/de/project";

const MESSAGES = { list: deList, meta: deMeta, project: deProject };

const AddTicketRow = dynamic(() => import("./list-extras").then((m) => m.AddTicketRow));
const SubtaskRows = dynamic(() => import("./list-lazy").then((m) => m.SubtaskRows));
const FieldValueCell = dynamic(() => import("./list-field-cells").then((m) => m.FieldValueCell));
const SumRow = dynamic(() => import("./list-field-cells").then((m) => m.SumRow));
const ColumnHeader = dynamic(() => import("./list-header").then((m) => m.ColumnHeader));
/** Default widths of the data columns until a person drags their own. */
const COL_CLASS = { status: "w-36", assignee: "w-40", due: "w-32", priority: "w-32", comments: "w-24 text-right" };
const TitleEditor = dynamic(() => import("./list-cell-editors").then((m) => m.TitleEditor), { ssr: false });

type Props = {
  groups: Group<TicketRow>[];
  groupBy: GroupBy;
  selected: Set<string>;
  onToggleSelect: (ids: string[], select: boolean) => void;
  onOpen: (ticketId: string) => void;
  onPatch: (ticketId: string, patch: TicketPatch) => void;
  today: string;
  openTicketId: string | null;
  /** Columns the person switched off. */
  hidden?: readonly ListColumn[];
  /** Order and widths of the columns (per person, Sprint 11c) and how to save a change. */
  layout?: ListLayout;
  onLayout?: (layout: ListLayout) => void;
  /** Custom fields shown as extra columns; a click on a cell edits the value in place. */
  fieldColumns?: FieldDef[];
  /** Status grouping only: "+ Ticket hinzufügen" at the end of each group. */
  onAddToGroup?: (statusId: string, title: string) => void;
  /** Drag & drop / arrow keys on the grip (manual order only): new sort key, and status when grouped by status. */
  onMove?: (ticketId: string, patch: Pick<TicketPatch, "sort" | "statusId">) => void;
  /** "+ Unteraufgabe" under a task row. */
  onAddSubtask?: (parentId: string, title: string) => void;
  /** Unfold the subtasks under each ticket that has some. */
  showSubtasks?: boolean;
  /** Done tickets left out per status group ("Erledigte anzeigen" off) and how to show them. */
  hiddenByGroup?: ReadonlyMap<string, number>;
  onShowHidden?: () => void;
};

/**
 * The list (Redesign X2, like emuchat): grouped, each group header with its colored label, the count
 * and a collapse toggle; 40 px rows with only a subtle bottom line; values are borderless chips.
 */
export function TicketList({ groups, groupBy, selected, onToggleSelect, onOpen, onPatch, today, openTicketId, hidden = [], fieldColumns = [], layout, onLayout, onAddToGroup, onAddSubtask, onMove, showSubtasks, hiddenByGroup, onShowHidden }: Props) {
  const t = useT(MESSAGES);
  const tl = t.list; // `t` is the ticket inside the row loop
  const tm = t.meta;
  const { workspaceId, project, statuses, labels, members } = useProjectInfo();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // The cell being edited in place: "<ticket id>:title" or "<ticket id>:<field id>".
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const numberFields = fieldColumns.filter((f) => f.type === "number");
  const showGroupHeaders = groupBy !== "none";
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const numberOf = new Map(groups.flatMap((g) => g.tickets.map((x) => [x.id, x.number] as const)));
  const show = (c: ListColumn) => !hidden.includes(c);
  const dataCols = (["status", "assignee", "due", "priority", "comments"] as const).filter(show);
  // Everything after the checkbox: key, title and the visible data columns.
  // Data and field columns in the person's order (Sprint 11c); key and title stay in front.
  const cols = orderColumns([...dataCols, ...fieldColumns.map((f) => f.id)], layout?.order ?? []).map((id) => ({ id, field: fieldColumns.find((f) => f.id === id) }));
  const colLabel = { status: t.project.colStatus, assignee: tl.colAssignee, due: tl.colDue, priority: t.project.colPriority, comments: tl.colComments };
  const span = 1 + (show("key") ? 1 : 0) + cols.length;
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const head = "py-2 text-left text-xs font-medium text-muted";

  /** The group's label in the look of its values: status label, priority flag, person. */
  const groupLabel = (g: Group<TicketRow>): ReactNode => {
    if (groupBy === "status") {
      const status = statuses.find((s) => s.id === g.key);
      if (status) return <StatusLabel status={status} />;
    }
    if (groupBy === "priority") return <PriorityValue value={Number(g.key.slice(1))} showNone />;
    if (groupBy === "assignee") return <PersonValue person={members.find((m) => m.id === g.key) ?? null} />;
    if (groupBy === "label" && g.color) {
      return (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
          <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: g.color }} />
          {g.label}
        </span>
      );
    }
    return <span className="text-sm font-semibold">{g.label}</span>;
  };


  // Subtask tickets sit under their parent when it is in the list too (feedback 2026-11-27, Sprint 11b);
  // the parent row folds them in and out.
  const inList = new Set(groups.flatMap((g) => g.tickets.map((x) => x.id)));
  const kidsOf = new Map<string, TicketRow[]>();
  for (const g of groups)
    for (const x of g.tickets)
      if (x.parentId && inList.has(x.parentId)) kidsOf.set(x.parentId, [...(kidsOf.get(x.parentId) ?? []), x].sort((a, b) => a.number - b.number));
  const top = (g: Group<TicketRow>) => g.tickets.filter((x) => !(x.parentId && inList.has(x.parentId)));
  const toggleExpanded = (id: string, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open ?? !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  // Drag & drop (feedback 2026-11-27, Sprint 11b): the grip drags a top-level row within its group or
  // into another status group; with the grip focused, ↑/↓ move it one place.
  const [drag, setDrag] = useState<{ id: string; over?: string; after?: boolean } | null>(null);
  const moveTo = (active: TicketRow, groupKey: string, list: TicketRow[], index: number) => {
    const others = list.filter((x) => x.id !== active.id);
    const sort = keyForIndex(others.map((x) => x.sort), Math.max(0, Math.min(index, others.length)));
    onMove?.(active.id, groupBy === "status" && groupKey !== active.statusId ? { statusId: groupKey, sort } : { sort });
  };
  const dropOn = (g: Group<TicketRow>, targetId: string | null, after: boolean) => {
    const active = drag && groups.flatMap((x) => x.tickets).find((x) => x.id === drag.id);
    setDrag(null);
    if (!active || active.id === targetId) return;
    const others = top(g).filter((x) => x.id !== active.id);
    const at = targetId ? others.findIndex((x) => x.id === targetId) + (after ? 1 : 0) : others.length;
    moveTo(active, g.key, top(g), at);
  };

  const renderRow = (t: TicketRow, nested: boolean, g?: Group<TicketRow>): ReactNode => {
                const pending = t.id.startsWith("temp-");
                const key = pending ? `${project.key}-…` : `${project.key}-${t.number}`;
                const done = doneIds.has(t.statusId);
                const overdue = dueBucket(t.dueDate, today, done) === "overdue";
                const ticketLabels = labels.filter((l) => t.labelIds.includes(l.id));
                const isOpen = openTicketId === t.id;
                const parentNumber = t.parentId && !nested ? numberOf.get(t.parentId) : undefined;
                const kids = kidsOf.get(t.id) ?? [];
                const unfolded = expanded.has(t.id);
                return (
                  <Fragment key={t.id}>
                    <tr
                      data-ticket-row={t.id}
                      aria-selected={selected.has(t.id)}
                      onDragOver={
                        drag && g
                          ? (e) => {
                              e.preventDefault();
                              const r = e.currentTarget.getBoundingClientRect();
                              const after = e.clientY > r.top + r.height / 2;
                              if (drag.over !== t.id || drag.after !== after) setDrag({ id: drag.id, over: t.id, after });
                            }
                          : undefined
                      }
                      onDrop={
                        drag && g
                          ? (e) => {
                              e.preventDefault();
                              dropOn(g, t.id, Boolean(drag.after));
                            }
                          : undefined
                      }
                      className={cn(
                        "group h-10 border-b border-border-subtle",
                        drag?.over === t.id && (drag.after ? "shadow-[inset_0_-2px_0_var(--accent)]" : "shadow-[inset_0_2px_0_var(--accent)]"),
                        drag?.id === t.id && "opacity-50",
                        // Selected and open rows are tinted (muted text stays ≥ 4.5:1 there, tokens.test.ts);
                        // the open ticket also gets the accent bar.
                        selected.has(t.id) || isOpen ? "bg-accent-soft" : "hover:bg-hover",
                        isOpen && "shadow-[inset_3px_0_0_var(--accent)]",
                        pending && "opacity-60",
                      )}
                    >
                      <td className="py-1 pr-2 pl-1 whitespace-nowrap">
                        {onMove ? (
                          g && !pending ? (
                            <button
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", key);
                                const row = e.currentTarget.closest("tr");
                                if (row) e.dataTransfer.setDragImage(row, 16, 20);
                                setDrag({ id: t.id });
                              }}
                              onDragEnd={() => setDrag(null)}
                              onKeyDown={(e) => {
                                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                                e.preventDefault();
                                const list = top(g);
                                const i = list.findIndex((x) => x.id === t.id);
                                if (e.key === "ArrowUp" ? i > 0 : i < list.length - 1) moveTo(t, g.key, list, e.key === "ArrowUp" ? i - 1 : i + 1);
                              }}
                              aria-label={tl.dragHandle(key)}
                              aria-keyshortcuts="ArrowUp ArrowDown"
                              title={tl.dragHint}
                              className="mr-0.5 inline-flex cursor-grab rounded-[var(--radius-badge)] align-middle text-muted opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
                            >
                              <Grip size={14} />
                            </button>
                          ) : (
                            <span aria-hidden className="mr-0.5 inline-block w-3.5" />
                          )
                        ) : null}
                        <input
                          type="checkbox"
                          checked={selected.has(t.id)}
                          disabled={pending}
                          onChange={(e) => onToggleSelect([t.id], e.target.checked)}
                          aria-label={tl.selectTicket(key)}
                          className="size-4 accent-[var(--accent)]"
                        />
                      </td>
                      {show("key") ? <td className="py-1 pr-2 font-mono text-xs whitespace-nowrap text-muted">{key}</td> : null}
                      <td className={cn("w-full max-w-0 py-1 pr-3", nested && "pl-6")}>
                        <div className="flex min-w-0 items-center gap-2">
                          {editing === `${t.id}:title` ? (
                            <TitleEditor value={t.title} label={tl.titleOf(key)} onSave={(title) => onPatch(t.id, { title })} onDone={() => setEditing(null)} />
                          ) : (
                          <>
                          <button
                            type="button"
                            data-open-ticket
                            disabled={pending}
                            onClick={() => onOpen(t.id)}
                            className="flex min-w-0 items-center gap-2 rounded-[var(--radius-badge)] text-left hover:underline"
                            aria-label={tl.open(key, t.title)}
                            aria-describedby={`type-${t.id}`}
                          >
                            {/* The button's name is key + title; the type is its description (aria-describedby). */}
                            <TypeIcon type={t.type} id={`type-${t.id}`} />
                            <span className={cn("truncate", done ? "text-muted line-through" : isOpen ? "font-semibold" : "font-medium")}>{t.title}</span>
                          </button>
                          {kids.length > 0 ? (
                            <button
                              type="button"
                              aria-expanded={unfolded}
                              onClick={() => toggleExpanded(t.id)}
                              aria-label={tl.subtaskCount(key, kids.length)}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-badge)] px-1 text-xs text-muted tabular-nums hover:bg-content hover:text-text"
                            >
                              {unfolded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                              {kids.length}
                            </button>
                          ) : null}
                          {pending || nested || t.type === "subtask" || !onAddSubtask ? null : (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(t.id, true)}
                              aria-label={tl.addSubtaskTo(key)}
                              title={tl.addSubtaskTo(key)}
                              className="shrink-0 rounded-[var(--radius-badge)] p-1 text-muted opacity-0 group-hover:opacity-100 hover:bg-content hover:text-text focus-visible:opacity-100"
                            >
                              <Plus size={14} />
                            </button>
                          )}
                          {pending ? null : (
                            <button
                              type="button"
                              onClick={() => setEditing(`${t.id}:title`)}
                              aria-label={tl.rename(key)}
                              title={tl.rename(key)}
                              className="shrink-0 rounded-[var(--radius-badge)] p-1 text-muted opacity-0 group-hover:opacity-100 hover:bg-content hover:text-text focus-visible:opacity-100"
                            >
                              <Pencil size={14} />
                            </button>
                          )}
                          </>
                          )}
                          {!show("comments") && t.commentCount > 0 ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted tabular-nums">
                              <CommentIcon size={14} />
                              {t.commentCount}
                              <span className="sr-only"> {tm.comments(t.commentCount)}</span>
                            </span>
                          ) : null}
                          <TicketMeta subtaskDone={t.subtaskDone} subtaskTotal={t.subtaskTotal} commentCount={0} attachmentCount={t.attachmentCount} />
                          {parentNumber !== undefined ? <span className="hidden shrink-0 font-mono text-xs text-muted lg:inline">↳ {project.key}-{parentNumber}</span> : null}
                          {ticketLabels.map((l) => (
                            <span key={l.id} className="hidden shrink-0 items-center gap-1 rounded-full border border-border px-1.5 text-[11px] text-muted sm:inline-flex">
                              <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: l.color }} />
                              {l.name}
                            </span>
                          ))}
                        </div>
                        {/* Phones: the columns as one read-only line; editing happens in the opened ticket. */}
                        {pending ? null : <MobileMeta ticket={t} today={today} done={done} />}
                      </td>
                      {pending ? (
                        cols.length > 0 ? <td colSpan={cols.length} className="hidden py-1 text-xs text-muted md:table-cell">{tl.saving}</td> : null
                      ) : (
                        <>
                          {cols.map((c) => {
                            const style = layout?.widths[c.id] ? { maxWidth: layout.widths[c.id] } : undefined;
                            const cell = "hidden py-1 pr-2 md:table-cell";
                            if (c.field) {
                              const f = c.field;
                              return (
                                <td key={c.id} className={cn(cell, "text-xs", !style && "max-w-48")} style={style}>
                                  <FieldValueCell field={f} value={t.fields[f.id]} ticketKey={key} nameOf={nameOf} onSave={(value) => onPatch(t.id, { fields: { [f.id]: value } })} />
                                </td>
                              );
                            }
                            switch (c.id) {
                              case "status":
                                return <td key={c.id} className={cell}><StatusPicker value={t.statusId} ticketLabel={key} onChange={(statusId) => onPatch(t.id, { statusId })} /></td>;
                              case "assignee":
                                return <td key={c.id} className={cell}><span className="flex min-w-0 items-center gap-1"><AssigneePicker value={t.assigneeId} ticketLabel={key} onChange={(assigneeId) => onPatch(t.id, { assigneeId })} /><ExtraAssigneeStack ids={t.extraAssigneeIds} max={1} /></span></td>;
                              case "due":
                                return <td key={c.id} className={cell}><DueDateInput value={t.dueDate} today={today} done={done} ticketLabel={key} overdue={overdue} onChange={(dueDate) => onPatch(t.id, { dueDate })} /></td>;
                              case "priority":
                                return <td key={c.id} className={cell}><PriorityPicker value={t.priority} ticketLabel={key} onChange={(priority) => onPatch(t.id, { priority })} /></td>;
                              default:
                                return (
                                  <td key={c.id} className={cn(cell, "text-right text-xs text-muted tabular-nums")}>
                                    {t.commentCount > 0 ? (
                                      <span className="inline-flex items-center gap-1">
                                        <CommentIcon size={14} />
                                        <span aria-hidden>{t.commentCount}</span>
                                        <span className="sr-only">{tm.comments(t.commentCount)}</span>
                                      </span>
                                    ) : (
                                      <span aria-hidden>–</span>
                                    )}
                                  </td>
                                );
                            }
                          })}
                        </>
                      )}
                    </tr>
                    {showSubtasks && !pending && t.subtaskTotal > 0 ? <SubtaskRows workspaceId={workspaceId} ticketId={t.id} ticketKey={key} colSpan={span} /> : null}
                    {unfolded ? kids.map((c) => renderRow(c, true)) : null}
                    {unfolded && onAddSubtask ? <AddTicketRow statusName={key} label={tl.addSubtaskIn(key)} placeholder={tl.addSubtask} startOpen={kids.length === 0} indent colSpan={span} onCreate={(title) => onAddSubtask(t.id, title)} /> : null}
                  </Fragment>
                );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm md:min-w-[760px]">
        <caption className="sr-only">{t.project.tableCaption(project.name)}</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={cn("py-2 pr-2 pl-1", onMove ? "w-14" : "w-9")}>
              <span className="sr-only">{t.list.select}</span>
            </th>
            {show("key") ? <th scope="col" className={cn(head, "w-20")}>{t.project.colKey}</th> : null}
            <th scope="col" className={head}>{t.project.colTitle}</th>
            {cols.map((c, i) => (
              <ColumnHeader
                key={c.id}
                id={c.id}
                label={c.field?.name ?? colLabel[c.id as keyof typeof colLabel]}
                className={COL_CLASS[c.id as keyof typeof COL_CLASS]}
                width={layout?.widths[c.id]}
                index={i}
                count={cols.length}
                onMove={(id, index) => layout && onLayout?.({ ...layout, order: moveColumn(cols.map((x) => x.id), layout.order, id, index) })}
                onWidth={(id, px) => layout && onLayout?.({ ...layout, widths: { ...layout.widths, [id]: px } })}
              />
            ))}
          </tr>
        </thead>
        {groups.map((g) => {
          const ids = g.tickets.filter((t) => !t.id.startsWith("temp-")).map((t) => t.id);
          const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
          const closed = showGroupHeaders && collapsed.has(g.key);
          const canAdd = Boolean(onAddToGroup) && showGroupHeaders;
          return (
            <tbody key={g.key}>
              {showGroupHeaders ? (
                <tr
                  // Dropped on the group header: to the end of that group (also when it is empty).
                  onDragOver={drag ? (e) => e.preventDefault() : undefined}
                  onDrop={
                    drag
                      ? (e) => {
                          e.preventDefault();
                          dropOn(g, null, true);
                        }
                      : undefined
                  }
                >
                  <td className="pt-5 pr-2 pb-2 pl-1 align-middle">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      disabled={ids.length === 0}
                      onChange={(e) => onToggleSelect(ids, e.target.checked)}
                      aria-label={t.list.selectGroup(g.label)}
                      className="size-4 accent-[var(--accent)]"
                    />
                  </td>
                  <th scope="rowgroup" colSpan={span} className="pt-5 pb-2 text-left font-normal">
                    <button
                      type="button"
                      aria-expanded={!closed}
                      onClick={() =>
                        setCollapsed((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.key)) next.delete(g.key);
                          else next.add(g.key);
                          return next;
                        })
                      }
                      className="-ml-1 inline-flex max-w-full items-center gap-2 rounded-[var(--radius-badge)] px-1 py-0.5 hover:bg-hover"
                    >
                      {closed ? <ChevronRight size={14} className="shrink-0 text-muted" /> : <ChevronDown size={14} className="shrink-0 text-muted" />}
                      {groupLabel(g)}
                      <span className="text-sm text-muted tabular-nums">{top(g).length}</span>
                    </button>
                    {hiddenByGroup?.get(g.key) ? (
                      <button type="button" onClick={onShowHidden} className="ml-2 text-xs text-muted underline-offset-2 hover:text-text hover:underline">
                        {tl.hiddenInGroup(hiddenByGroup.get(g.key)!)} · {tl.showHidden}
                      </button>
                    ) : null}
                  </th>
                </tr>
              ) : null}
              {!closed && g.tickets.length === 0 && showGroupHeaders && !canAdd ? (
                <tr className="border-b border-border-subtle">
                  <td />
                  <td colSpan={span} className="py-2 text-xs text-muted">{t.list.emptyGroup}</td>
                </tr>
              ) : null}
              {closed
                ? null
                : top(g).map((t) => renderRow(t, false, g))}
              {!closed && numberFields.length > 0 && g.tickets.length > 0 ? <SumRow fields={cols.map((c) => c.field)} tickets={g.tickets} labelSpan={span - cols.length} nameOf={nameOf} /> : null}
              {!closed && canAdd && onAddToGroup ? <AddTicketRow statusName={g.label} colSpan={span} onCreate={(title) => onAddToGroup(g.key, title)} /> : null}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function MobileMeta({ ticket, today, done }: { ticket: TicketRow; today: string; done: boolean }) {
  const { statuses, members } = useProjectInfo();
  const status = statuses.find((x) => x.id === ticket.statusId);
  const assignee = members.find((m) => m.id === ticket.assigneeId);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs md:hidden">
      {status ? <StatusLabel status={status} /> : null}
      {ticket.priority > 0 ? <PriorityValue value={ticket.priority} /> : null}
      {assignee ? <PersonValue person={assignee} /> : null}
      <ExtraAssigneeStack ids={ticket.extraAssigneeIds} />
      {ticket.dueDate ? <DueValue date={ticket.dueDate} today={today} done={done} /> : null}
    </div>
  );
}
