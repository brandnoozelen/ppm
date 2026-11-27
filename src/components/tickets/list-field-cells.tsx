"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { fieldValueText, type FieldDef, type FieldValue } from "@/lib/custom-fields";
import { useT } from "@/lib/i18n/client";
import deList from "@/lib/i18n/de/list";

const MESSAGES = { list: deList };

// Custom field columns of the list (feedback 2026-11-27, Sprint 11b): loaded only when the space
// shows field columns, to keep the space page within the JS budget. The editors load on first click.
const FieldCellEditor = dynamic(() => import("./list-cell-editors").then((m) => m.FieldCellEditor), { ssr: false });

type NameOf = (id: string) => string;

/** A custom field value in a list cell: the option's color dot for dropdowns, otherwise text. */
function FieldCell({ field, value, nameOf }: { field: FieldDef; value: FieldValue | undefined; nameOf: NameOf }) {
  const text = fieldValueText(field, value, nameOf);
  if (!text) return <span aria-hidden className="text-muted">–</span>;
  const option = field.type === "select" ? field.options.find((o) => o.id === value) : undefined;
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={text}>
      {option ? <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: option.color }} /> : null}
      <span className="truncate">{text}</span>
    </span>
  );
}

/** A field cell that edits in place: checkboxes tick directly, everything else opens its input on click. */
export function FieldValueCell({ field, value, ticketKey, nameOf, onSave }: { field: FieldDef; value: FieldValue | undefined; ticketKey: string; nameOf: NameOf; onSave: (value: FieldValue | null) => void }) {
  const t = useT(MESSAGES);
  const [editing, setEditing] = useState(false);
  const label = `${field.name} ${ticketKey}`;
  if (editing) return <FieldCellEditor field={field} value={value} label={label} onSave={onSave} onDone={() => setEditing(false)} />;
  if (field.type === "checkbox") {
    return <input type="checkbox" checked={value === true} aria-label={label} onChange={(e) => onSave(e.target.checked)} className="ml-1.5 size-4 accent-[var(--accent)]" />;
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={t.list.fieldCell(field.name, ticketKey, fieldValueText(field, value, nameOf))}
      className="flex h-7 w-full min-w-0 items-center rounded-[var(--radius-badge)] px-1.5 text-left hover:bg-content hover:ring-1 hover:ring-border"
    >
      <FieldCell field={field} value={value} nameOf={nameOf} />
    </button>
  );
}

/** "Summe" under a group: the total of each number column (currency fields carry their unit). */
export function SumRow({ fields, tickets, labelSpan, nameOf }: { fields: Array<FieldDef | undefined>; tickets: TicketRow[]; labelSpan: number; nameOf: NameOf }) {
  const t = useT(MESSAGES);
  return (
    <tr className="hidden md:table-row">
      <td />
      <td colSpan={labelSpan} className="py-1.5 pr-3 text-right text-xs text-muted">{t.list.sum}</td>
      {fields.map((f, i) => {
        if (f?.type !== "number") return <td key={f?.id ?? i} />;
        const values = tickets.map((x) => x.fields[f.id]).filter((v): v is number => typeof v === "number");
        // Rounded so 0.1 + 0.2 shows as 0,3.
        const text = values.length ? fieldValueText(f, Math.round(values.reduce((a, b) => a + b, 0) * 1e6) / 1e6, nameOf) : "–";
        return (
          <td key={f.id} className="py-1.5 pr-2 pl-1.5 text-xs font-semibold tabular-nums" aria-label={t.list.sumOf(f.name, text)}>
            {text}
          </td>
        );
      })}
    </tr>
  );
}
