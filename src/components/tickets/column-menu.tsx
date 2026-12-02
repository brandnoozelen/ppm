"use client";

import { useEffect, useState } from "react";
import type { FieldDef } from "@/lib/custom-fields";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import type { Messages } from "@/lib/i18n/de";
import { LIST_COLUMNS, type ListColumn } from "./list-columns";
import deList from "@/lib/i18n/de/list";
import deProject from "@/lib/i18n/de/project";

const MESSAGES = { list: deList, project: deProject };

const COLUMN_LABEL = (t: Pick<Messages, "list" | "project">, c: ListColumn) =>
  ({ key: t.project.colKey, status: t.project.colStatus, priority: t.project.colPriority, assignee: t.list.colAssignee, responsible: t.list.colResponsible, due: t.list.colDue, comments: t.list.colComments })[c];

/** Content of the list's "Spalten" menu: search, built-in columns, custom field columns (loaded on first open). */
export type ColumnMenuProps = {
  alignLeft: boolean;
  hidden: ListColumn[];
  onHidden: (columns: ListColumn[]) => void;
  fields: FieldDef[];
  shown: string[];
  onShownFields?: (ids: string[]) => void;
};

export function ColumnMenu({ alignLeft, hidden, onHidden, fields, shown, onShownFields }: ColumnMenuProps) {
  // Field columns render through a lazily loaded module; fetch it while the menu is open so a ticked
  // field shows at once.
  useEffect(() => {
    if (fields.length) void import("./list-field-cells");
  }, [fields.length]);
  const t = useT(MESSAGES);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);
  const shownFieldList = fields.filter((f) => matches(f.name));
  return (
    <fieldset className={cn("absolute z-20 mt-1", alignLeft ? "left-0" : "right-0", "flex min-w-44 flex min-w-44 flex-col gap-1.5 rounded-[var(--radius-card)] border border-border bg-surface p-3 shadow-float")}>
      <legend className="sr-only">{t.list.columns}</legend>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t.list.searchColumns}
        aria-label={t.list.searchColumns}
        className="mb-1 h-8 w-56 rounded-[var(--radius-field)] border border-border bg-content px-2 text-[13px] placeholder:text-muted"
      />
      {LIST_COLUMNS.filter((c) => matches(COLUMN_LABEL(t, c))).map((c) => (
        <label key={c} className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={!hidden.includes(c)}
            onChange={(e) => onHidden(e.target.checked ? hidden.filter((x) => x !== c) : [...hidden, c])}
            className="size-4 accent-[var(--accent)]"
          />
          {COLUMN_LABEL(t, c)}
        </label>
      ))}
      {fields.length > 0 ? (
        <>
          <span className="mt-2 text-xs font-semibold text-muted">{t.list.fieldColumns}</span>
          <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
            {shownFieldList.length === 0 ? <span className="text-xs text-muted">{t.list.noColumnMatch}</span> : null}
            {shownFieldList.map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={shown.includes(f.id)}
                  onChange={(e) => onShownFields?.(e.target.checked ? [...shown, f.id] : shown.filter((x) => x !== f.id))}
                  className="size-4 accent-[var(--accent)]"
                />
                {f.name}
              </label>
            ))}
          </div>
        </>
      ) : null}
    </fieldset>
  );
}
