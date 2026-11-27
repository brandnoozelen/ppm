"use client";

import type { TicketRow } from "@/db/queries/tickets";
import { ChevronDown, ChevronRight, Grip, Pencil, Plus } from "@/components/ui/icons";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { ExtraAssigneeStack } from "./people-parts";
import { DueValue, PersonValue, PriorityValue, StatusLabel } from "./ticket-ui";
import deList from "@/lib/i18n/de/list";

const MESSAGES = { list: deList };

// Parts of a list row loaded with next/dynamic (rendered on the server, scripts after the page) to
// keep the space page within the JS budget.

/** Phones: the columns as one read-only line; editing happens in the opened ticket. */
export function MobileMeta({ ticket, today, done }: { ticket: TicketRow; today: string; done: boolean }) {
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

/** Drag handle of a row (Sprint 11b): drag it, or ↑/↓ while it has the focus. */
export function RowGrip({ ticketKey, onStart, onEnd, onStep }: { ticketKey: string; onStart: () => void; onEnd: () => void; onStep: (by: -1 | 1) => void }) {
  const t = useT(MESSAGES);
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", ticketKey);
        const row = e.currentTarget.closest("tr");
        if (row) e.dataTransfer.setDragImage(row, 16, 20);
        onStart();
      }}
      onDragEnd={onEnd}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        onStep(e.key === "ArrowUp" ? -1 : 1);
      }}
      aria-label={t.list.dragHandle(ticketKey)}
      aria-keyshortcuts="ArrowUp ArrowDown"
      title={t.list.dragHint}
      className="mr-0.5 inline-flex cursor-grab rounded-[var(--radius-badge)] align-middle text-muted opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
    >
      <Grip size={14} />
    </button>
  );
}

const hoverButton = "shrink-0 rounded-[var(--radius-badge)] p-1 text-muted opacity-0 group-hover:opacity-100 hover:bg-content hover:text-text focus-visible:opacity-100";

/** After the title (Sprint 11b): subtask count to fold them, "+" for a new subtask, pencil to rename. */
export function RowActions({ ticketKey, subtasks, unfolded, canAddSubtask, onToggle, onRename }: { ticketKey: string; subtasks: number; unfolded: boolean; canAddSubtask: boolean; onToggle: (open?: boolean) => void; onRename: () => void }) {
  const t = useT(MESSAGES);
  return (
    <>
      {subtasks > 0 ? (
        <button
          type="button"
          aria-expanded={unfolded}
          onClick={() => onToggle()}
          aria-label={t.list.subtaskCount(ticketKey, subtasks)}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-badge)] px-1 text-xs text-muted tabular-nums hover:bg-content hover:text-text"
        >
          {unfolded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {subtasks}
        </button>
      ) : null}
      {canAddSubtask ? (
        <button type="button" onClick={() => onToggle(true)} aria-label={t.list.addSubtaskTo(ticketKey)} title={t.list.addSubtaskTo(ticketKey)} className={hoverButton}>
          <Plus size={14} />
        </button>
      ) : null}
      <button type="button" onClick={onRename} aria-label={t.list.rename(ticketKey)} title={t.list.rename(ticketKey)} className={hoverButton}>
        <Pencil size={14} />
      </button>
    </>
  );
}
