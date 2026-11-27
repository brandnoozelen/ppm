"use client";

import type { FieldDef } from "@/lib/custom-fields";
import { useState, type ReactNode } from "react";
import { ChevronDown, Plus } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import type { ColumnMenuProps } from "./column-menu";
import type { ListColumn } from "./list-columns";
import type { GroupBy, SortBy } from "./list-model";
import deList from "@/lib/i18n/de/list";
import deProject from "@/lib/i18n/de/project";

const MESSAGES = { list: deList, project: deProject };

// Small additions to the list view (docs/ONBOARDING.md §4): add a ticket at the end of a status
// group, a new status at the end of the list (admins), subtasks unfolded under a ticket and the
// toolbar switches "Erledigte anzeigen", "Unteraufgaben anzeigen" and the column chooser.

export const ghostRow = "inline-flex items-center gap-1.5 rounded-[var(--radius-badge)] px-2 py-1 text-sm text-muted hover:bg-hover hover:text-text";

/** "+ Ticket hinzufügen" at the end of a status group; Enter creates, the field stays for the next one. */
export function AddTicketRow({ statusName, colSpan, onCreate, label, placeholder, startOpen, indent }: { statusName: string; colSpan: number; onCreate: (title: string) => void; label?: string; placeholder?: string; startOpen?: boolean; indent?: boolean }) {
  const t = useT(MESSAGES).list;
  const [open, setOpen] = useState(Boolean(startOpen));
  const [title, setTitle] = useState("");
  return (
    <tr>
      <td />
      <td colSpan={colSpan} className={cn("py-1", indent && "pl-6")}>
        {open ? (
          <input
            autoFocus
            value={title}
            maxLength={500}
            aria-label={label ?? t.addTicketIn(statusName)}
            placeholder={placeholder ?? t.addTicket}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && title.trim()) {
                e.preventDefault();
                onCreate(title.trim());
                setTitle("");
              } else if (e.key === "Escape") {
                setOpen(false);
                setTitle("");
              }
            }}
            onBlur={() => !title.trim() && setOpen(false)}
            className="h-8 w-full max-w-md rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm placeholder:text-muted"
          />
        ) : (
          <button type="button" onClick={() => setOpen(true)} aria-label={label ?? t.addTicketIn(statusName)} className={cn(ghostRow, "-ml-2")}>
            <Plus size={14} />
            {placeholder ?? t.addTicket}
          </button>
        )}
      </td>
    </tr>
  );
}


/** Toolbar switches of the list as borderless chips: done tickets, subtasks, columns. */
export function ListOptions(props: {
  chip: (active: boolean) => string;
  /** "Gruppieren" and "Sortieren" (moved here from the space page to keep its JS within budget). */
  groups: readonly GroupBy[];
  groupBy: GroupBy;
  onGroupBy: (group: string) => void;
  sorts: readonly SortBy[];
  /** Sort key or "f.<field id>". */
  sortValue: string;
  sortFields: FieldDef[];
  onSort: (value: string) => void;
  showDone: boolean;
  onShowDone: (on: boolean) => void;
  showSubtasks: boolean;
  onShowSubtasks: (on: boolean) => void;
  hidden: ListColumn[];
  onHidden: (columns: ListColumn[]) => void;
  /** Custom fields of the space; shown ones become extra columns (URL fields=…). */
  fields?: FieldDef[];
  shownFields?: string[];
  onShownFields?: (ids: string[]) => void;
  /**
   * The column menu, loaded on first open by the caller: this module is itself loaded with
   * next/dynamic, and a nested next/dynamic here confuses Turbopack's dev chunk manifest (404).
   */
  menu: (props: ColumnMenuProps) => ReactNode;
}) {
  const fields = props.fields ?? [];
  const shown = props.shownFields ?? [];
  const t = useT(MESSAGES);
  // The toolbar wraps on narrower screens: when "Spalten" lands in the left half, a right-aligned
  // menu would reach under the sidebar – open it towards the right there.
  const [alignLeft, setAlignLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const selectInChip = "h-7 cursor-pointer rounded-[var(--radius-badge)] bg-transparent px-1 font-medium text-text";
  return (
    <>
      <label className={cn(props.chip(props.groupBy !== "status"), "pr-1")}>
        {t.list.groupBy}
        <select value={props.groupBy} onChange={(e) => props.onGroupBy(e.target.value)} className={selectInChip}>
          {props.groups.map((g) => <option key={g} value={g}>{t.list.groups[g]}</option>)}
        </select>
      </label>
      <label className={cn(props.chip(props.sortValue !== "manual"), "pr-1")}>
        {t.list.sortBy}
        <select value={props.sortValue} onChange={(e) => props.onSort(e.target.value)} className={selectInChip}>
          {props.sorts.map((s) => <option key={s} value={s}>{t.list.sorts[s]}</option>)}
          {props.sortFields.map((f) => <option key={f.id} value={`f.${f.id}`}>{t.list.sortByField(f.name)}</option>)}
        </select>
      </label>
      <label className={cn(props.chip(props.showDone), "cursor-pointer")}>
        <input type="checkbox" checked={props.showDone} onChange={(e) => props.onShowDone(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        {t.list.showDone}
      </label>
      <label className={cn(props.chip(props.showSubtasks), "cursor-pointer")}>
        <input type="checkbox" checked={props.showSubtasks} onChange={(e) => props.onShowSubtasks(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        {t.list.showSubtasks}
      </label>
      <details
        className="relative hidden md:block"
        onToggle={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setOpen(e.currentTarget.open);
          if (e.currentTarget.open) setAlignLeft(box.left + box.width / 2 < window.innerWidth / 2);
        }}
      >
        <summary className={cn(props.chip(props.hidden.length > 0 || shown.length > 0), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
          {t.list.columns}
          <ChevronDown size={14} />
        </summary>
        {open ? props.menu({ alignLeft, hidden: props.hidden, onHidden: props.onHidden, fields, shown, onShownFields: props.onShownFields }) : null}
      </details>
    </>
  );
}
