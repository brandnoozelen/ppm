"use client";

import { useEffect, useRef, useState } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { OpenOut } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { fieldsForSpace, normalizeFieldValue, type FieldDef, type FieldValue } from "@/lib/custom-fields";
import { useT } from "@/lib/i18n/client";
import { MAX_CUSTOM_FIELD_TEXT } from "@/lib/limits";
import type { TicketPatch } from "@/lib/validation/ticket";
import { useProjectInfo } from "./context";
import deFields from "@/lib/i18n/de/fields";

const MESSAGES = { fields: deFields };
const control = "h-7 w-full min-w-0 rounded-[var(--radius-badge)] border border-transparent bg-transparent px-1.5 text-sm hover:border-border focus:border-accent";

type Save = (value: FieldValue | null) => void;

/** Text-like input that saves on blur / Enter, and when the panel closes with unsaved text. */
function DraftInput({ value, type, label, multiline, onSave, onInvalid }: { value: string; type: "text" | "number" | "url"; label: string; multiline?: boolean; onSave: (raw: string) => void; onInvalid?: boolean }) {
  const [draft, setDraft] = useState(value);
  const latest = useRef({ draft, value, onSave });
  useEffect(() => {
    latest.current = { draft, value, onSave };
  });
  useEffect(
    () => () => {
      const { draft: d, value: v, onSave: s } = latest.current;
      if (d !== v) s(d);
    },
    [],
  );
  const commit = () => {
    if (draft !== value) onSave(draft);
  };
  const common = {
    value: draft,
    "aria-label": label,
    "aria-invalid": onInvalid || undefined,
    onBlur: commit,
  };
  if (multiline) {
    return (
      <textarea
        {...common}
        rows={1}
        maxLength={MAX_CUSTOM_FIELD_TEXT}
        onChange={(e) => setDraft(e.target.value)}
        className={cn(control, "field-sizing-content h-auto min-h-7 resize-none py-1")}
      />
    );
  }
  return (
    <input
      {...common}
      type={type === "number" ? "text" : type}
      inputMode={type === "number" ? "decimal" : undefined}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      className={control}
    />
  );
}

/** Chips with a remove button and a native select to add one more (dropdown options or people). */
function ChipList({ items, choices, label, onChange }: { items: Array<{ id: string; name: string; color?: string }>; choices: Array<{ id: string; name: string }>; label: string; onChange: (ids: string[]) => void }) {
  const t = useT(MESSAGES);
  const ids = items.map((i) => i.id);
  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1">
      {items.map((i) => (
        <span key={i.id} className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs">
          {i.color ? <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: i.color }} /> : null}
          {i.name}
          <button type="button" onClick={() => onChange(ids.filter((x) => x !== i.id))} aria-label={t.fields.removeValue(i.name)} className="rounded-full px-1 text-muted hover:bg-hover hover:text-text">
            ×
          </button>
        </span>
      ))}
      {choices.length > 0 ? (
        <select
          value=""
          aria-label={label}
          onChange={(e) => {
            if (e.target.value) onChange([...ids, e.target.value]);
          }}
          className="h-7 max-w-40 rounded-[var(--radius-badge)] bg-transparent px-1 text-xs text-muted hover:bg-hover"
        >
          <option value="">{t.fields.add}</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

export function FieldInput({ field, value, label, onSave }: { field: FieldDef; value: FieldValue | undefined; label: string; onSave: Save }) {
  const t = useT(MESSAGES);
  const { members } = useProjectInfo();
  const [invalid, setInvalid] = useState(false);
  const saveRaw = (raw: unknown) => {
    const r = normalizeFieldValue(field, raw);
    if ("problem" in r) return setInvalid(true);
    setInvalid(false);
    onSave(r.value);
  };

  switch (field.type) {
    case "text":
      return <DraftInput value={typeof value === "string" ? value : ""} type="text" multiline label={label} onSave={saveRaw} />;
    case "number":
      return (
        <span className="flex items-center gap-1">
          <DraftInput value={value === undefined ? "" : String(value)} type="number" label={label} onSave={saveRaw} onInvalid={invalid} />
          {field.config.unit ? <span className="shrink-0 text-xs text-muted">{field.config.unit}</span> : null}
        </span>
      );
    case "url":
      return (
        <span className="flex items-center gap-1">
          <DraftInput value={typeof value === "string" ? value : ""} type="url" label={label} onSave={saveRaw} onInvalid={invalid} />
          {typeof value === "string" && value ? (
            <a href={value} target="_blank" rel="noopener noreferrer" aria-label={t.fields.openLink} className="shrink-0 rounded p-1 text-accent hover:bg-hover">
              <OpenOut aria-hidden className="size-3.5" />
            </a>
          ) : null}
        </span>
      );
    case "date":
      return (
        <input
          type="date"
          value={typeof value === "string" ? value : ""}
          aria-label={label}
          onChange={(e) => saveRaw(e.target.value)}
          className={cn("h-7 rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover", !value && "text-muted")}
        />
      );
    case "checkbox":
      return <input type="checkbox" checked={value === true} aria-label={label} onChange={(e) => saveRaw(e.target.checked)} className="ml-1.5 size-4" />;
    case "select": {
      const current = field.options.find((o) => o.id === value);
      return (
        <span className="flex items-center gap-1.5">
          {current ? <span aria-hidden className="ml-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: current.color }} /> : null}
          <select value={current?.id ?? ""} aria-label={label} onChange={(e) => saveRaw(e.target.value)} className={cn(control, "w-auto max-w-full", !current && "text-muted")}>
            <option value="">{t.fields.empty_value}</option>
            {field.options.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </span>
      );
    }
    case "multi_select": {
      const ids = Array.isArray(value) ? value : [];
      return (
        <ChipList
          label={label}
          items={field.options.filter((o) => ids.includes(o.id))}
          choices={field.options.filter((o) => !ids.includes(o.id))}
          onChange={(next) => saveRaw(next)}
        />
      );
    }
    case "people": {
      const ids = Array.isArray(value) ? value : [];
      return (
        <ChipList
          label={label}
          items={ids.map((id) => ({ id, name: members.find((m) => m.id === id)?.name ?? "?" }))}
          choices={members.filter((m) => !ids.includes(m.id)).map((m) => ({ id: m.id, name: m.name }))}
          onChange={(next) => saveRaw(next)}
        />
      );
    }
  }
}

/** The custom fields of the ticket's space as rows of the detail's property list (dt/dd pairs). */
export function CustomFieldRows({ ticket, ticketKey, onPatch }: { ticket: TicketRow; ticketKey: string; onPatch: (patch: TicketPatch) => void }) {
  const t = useT(MESSAGES);
  const { fields } = useProjectInfo();
  const mine = fieldsForSpace(fields, ticket.projectId);
  // Only filled fields are shown (feedback 2026-11-27); "+ Feld hinzufügen" reveals another one. A
  // field stays visible while this task is open, even when its value is cleared again.
  const [shown, setShown] = useState<{ ticketId: string; ids: Set<string> }>({ ticketId: ticket.id, ids: new Set() });
  const revealed = shown.ticketId === ticket.id ? shown.ids : new Set<string>();
  const filled = mine.filter((f) => hasValue(ticket.fields[f.id])).map((f) => f.id);
  const missing = filled.filter((id) => !revealed.has(id));
  if (missing.length > 0) setShown({ ticketId: ticket.id, ids: new Set([...revealed, ...missing]) });
  const visible = mine.filter((f) => revealed.has(f.id) || filled.includes(f.id));
  const hidden = mine.filter((f) => !visible.includes(f));
  if (mine.length === 0) return null;
  return (
    <>
      <dt className="col-span-2 mt-3 border-t border-border-subtle pt-3 text-xs font-semibold tracking-wide text-muted uppercase">{t.fields.section}</dt>
      {visible.map((f) => (
        <FieldRow key={f.id} field={f} value={ticket.fields[f.id]} label={t.fields.valueOf(f.name, ticketKey)} onSave={(value) => onPatch({ fields: { [f.id]: value } })} />
      ))}
      {hidden.length > 0 ? (
        <dd className="col-span-2">
          <select
            value=""
            aria-label={t.fields.addFieldLabel}
            onChange={(e) => {
              const id = e.target.value;
              if (id) setShown({ ticketId: ticket.id, ids: new Set([...revealed, id]) });
            }}
            className="h-7 cursor-pointer rounded-[var(--radius-badge)] bg-transparent px-1 text-sm text-accent-strong hover:bg-hover"
          >
            <option value="">{t.fields.addField}</option>
            {hidden.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </dd>
      ) : null}
    </>
  );
}

/** A value worth showing: not empty, not an empty list, not an unticked checkbox. */
function hasValue(v: FieldValue | undefined): boolean {
  if (v === undefined || v === null || v === false || v === "") return false;
  return !Array.isArray(v) || v.length > 0;
}

function FieldRow({ field, value, label, onSave }: { field: FieldDef; value: FieldValue | undefined; label: string; onSave: Save }) {
  const multi = field.type === "text" || field.type === "multi_select" || field.type === "people";
  return (
    <>
      <dt className={cn("min-w-0 truncate text-muted", multi && "self-start pt-1.5")} title={field.name}>{field.name}</dt>
      <dd className="min-w-0">
        <FieldInput field={field} value={value} label={label} onSave={onSave} />
      </dd>
    </>
  );
}
