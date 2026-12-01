"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { fieldValueText, type FieldDef, type FieldValue } from "@/lib/custom-fields";
import { cn } from "@/lib/cn";
import { letterColor } from "@/components/ui/space-icon";
import { useT } from "@/lib/i18n/client";
import deList from "@/lib/i18n/de/list";
import deListCalc from "@/lib/i18n/de/listCalc";

const MESSAGES = { list: deList, listCalc: deListCalc };

// Custom field columns of the list (feedback 2026-11-27, Sprint 11b): loaded only when the space
// shows field columns, to keep the space page within the JS budget. The editors load on first click.
const FieldCellEditor = dynamic(() => import("./list-cell-editors").then((m) => m.FieldCellEditor), { ssr: false });

type NameOf = (id: string) => string;

/** Option label as a colored fill like ClickUp (feedback 2026-12-01); options without a color stay neutral. */
function OptionFill({ name, color, grow }: { name: string; color: string; grow?: boolean }) {
  const style = color ? { backgroundColor: color, color: letterColor(color) } : undefined;
  return (
    <span className={cn("inline-flex h-6 min-w-0 items-center truncate rounded px-2 text-xs", grow && "w-full", !style && "bg-hover text-text")} style={style}>
      <span className="truncate">{name}</span>
    </span>
  );
}

/** A custom field value in a list cell: dropdowns and labels as colored fills, otherwise text. */
function FieldCell({ field, value, nameOf }: { field: FieldDef; value: FieldValue | undefined; nameOf: NameOf }) {
  const text = fieldValueText(field, value, nameOf);
  if (!text) return <span aria-hidden className="text-muted">–</span>;
  if (field.type === "select") {
    const option = field.options.find((o) => o.id === value);
    if (option) return <OptionFill name={option.name} color={option.color} grow />;
  }
  if (field.type === "multi_select" && Array.isArray(value)) {
    const options = value.map((id) => field.options.find((o) => o.id === id)).filter((o) => o !== undefined);
    if (options.length) {
      return (
        <span className="flex min-w-0 items-center gap-1" title={text}>
          <OptionFill name={options[0]!.name} color={options[0]!.color} />
          {options.length > 1 ? <span className="shrink-0 rounded-full bg-hover px-1.5 text-[11px] font-semibold text-secondary">+{options.length - 1}</span> : null}
        </span>
      );
    }
  }
  return (
    <span className={cn("min-w-0 truncate", field.type === "number" && "tabular-nums")} title={text}>
      {text}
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
      className={cn("flex h-7 w-full min-w-0 items-center rounded-[var(--radius-badge)] px-1.5 text-left hover:bg-content hover:ring-1 hover:ring-border", field.type === "number" && "justify-end")}
    >
      <FieldCell field={field} value={value} nameOf={nameOf} />
    </button>
  );
}

/**
 * "Berechnen" under each field column of a group, like ClickUp (feedback 2026-12-01): a click shows the
 * sum for numbers (currency fields carry their unit), for other fields how many tasks have a value;
 * a second click hides it again. Remembered per person (list_layout.calcs).
 */
export function CalcRow({ fields, tickets, labelSpan, nameOf, calcs, onCalcs }: { fields: Array<FieldDef | undefined>; tickets: TicketRow[]; labelSpan: number; nameOf: NameOf; calcs: string[]; onCalcs: (ids: string[]) => void }) {
  const t = useT(MESSAGES);
  const button = "rounded-[var(--radius-badge)] px-1.5 py-0.5 text-xs hover:bg-hover";
  return (
    <tr className="hidden md:table-row">
      <td />
      <td colSpan={labelSpan} />
      {fields.map((f, i) => {
        if (!f) return <td key={i} />;
        const on = calcs.includes(f.id);
        let text = "";
        let label = t.listCalc.calcOff(f.name);
        if (on && f.type === "number") {
          const values = tickets.map((x) => x.fields[f.id]).filter((v): v is number => typeof v === "number");
          // Rounded so 0.1 + 0.2 shows as 0,3.
          text = values.length ? fieldValueText(f, Math.round(values.reduce((a, b) => a + b, 0) * 1e6) / 1e6, nameOf) : "–";
          label = `${t.list.sumOf(f.name, text)} – ${label}`;
        } else if (on) {
          const filled = tickets.filter((x) => fieldValueText(f, x.fields[f.id], nameOf) !== "").length;
          text = t.listCalc.filled(filled, tickets.length);
          label = `${t.listCalc.filledOf(f.name, filled, tickets.length)} – ${label}`;
        }
        return (
          <td key={f.id} className={cn("py-1 pr-2 pl-1", f.type === "number" && "text-right")}>
            <button
              type="button"
              aria-pressed={on}
              aria-label={on ? label : t.listCalc.calcFor(f.name)}
              onClick={() => onCalcs(on ? calcs.filter((x) => x !== f.id) : [...calcs, f.id])}
              className={cn(button, on ? "font-semibold text-text tabular-nums" : "text-muted")}
            >
              {on ? (f.type === "number" ? <>{t.list.sum} {text}</> : text) : t.listCalc.calc}
            </button>
          </td>
        );
      })}
    </tr>
  );
}
