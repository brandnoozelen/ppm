"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FieldWithCount, SpaceOption } from "@/db/queries/custom-fields";
import { Button } from "@/components/ui/button";
import { Close } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { FIELD_TYPES, type FieldDef, type FieldType } from "@/lib/custom-fields";
import { useT } from "@/lib/i18n/client";
import type { Messages } from "@/lib/i18n/de";
import { MAX_CUSTOM_FIELD_NAME, MAX_CUSTOM_FIELD_OPTIONS } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";
import { createFieldAction, deleteFieldAction, updateFieldAction, type FieldActionResult } from "./actions";
import deFields from "@/lib/i18n/de/fields";

const MESSAGES = { fields: deFields };
const COLORS = Object.values(PALETTE);
const hasOptions = (type: FieldType) => type === "select" || type === "multi_select";
const inputClass = "h-9 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm";

type OptionDraft = { id?: string; name: string; color: string };

function Status({ result }: { result: FieldActionResult | null }) {
  return (
    <span role={result && !result.ok ? "alert" : "status"} className={cn("text-xs empty:hidden", result && !result.ok ? "text-prio-urgent-ink" : "text-status-done-ink")}>
      {result ? (result.ok ? result.message : result.error) : ""}
    </span>
  );
}

/** "Gilt für": every space or a chosen set (at least one). */
function SpacesChooser({ spaces, value, onChange }: { spaces: SpaceOption[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  const t = useT(MESSAGES);
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[13px] text-muted">{t.fields.where}</legend>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={value === null} onChange={() => onChange(null)} />
          {t.fields.allSpaces}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={value !== null} onChange={() => onChange([])} />
          {t.fields.someSpaces}
        </label>
      </div>
      {value !== null ? (
        <ul aria-label={t.fields.chooseSpaces} className="grid max-h-56 gap-1 overflow-y-auto rounded-[var(--radius-field)] border border-border p-2 sm:grid-cols-2">
          {spaces.map((s) => (
            <li key={s.id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={value.includes(s.id)}
                  onChange={(e) => onChange(e.target.checked ? [...value, s.id] : value.filter((id) => id !== s.id))}
                />
                <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="truncate">{s.name}</span>
                <span className="font-mono text-xs text-muted">{s.key}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </fieldset>
  );
}

/** The options of a dropdown/labels field: color, name, order; removing one asks on save. */
function OptionsEditor({ fieldName, options, onChange }: { fieldName: string; options: OptionDraft[]; onChange: (o: OptionDraft[]) => void }) {
  const t = useT(MESSAGES);
  const set = (i: number, patch: Partial<OptionDraft>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-[13px] text-muted">{t.fields.options}</legend>
      <ol className="flex max-h-80 flex-col gap-1 overflow-y-auto">
        {options.map((o, i) => (
          <li key={o.id ?? `new-${i}`} className="flex items-center gap-1.5">
            <input
              type="color"
              value={o.color.toLowerCase()}
              aria-label={t.fields.optionColor(o.name || String(i + 1))}
              onChange={(e) => set(i, { color: e.target.value.toUpperCase() })}
              className="size-7 shrink-0 cursor-pointer rounded-[var(--radius-badge)] border border-border bg-transparent p-0.5"
            />
            <input
              value={o.name}
              maxLength={MAX_CUSTOM_FIELD_NAME}
              aria-label={t.fields.optionName(fieldName, i + 1)}
              onChange={(e) => set(i, { name: e.target.value })}
              className={cn(inputClass, "h-8 min-w-0 flex-1")}
            />
            <Button
              size="icon"
              variant="ghost"
              disabled={i === 0}
              aria-label={t.fields.moveOptionUp(o.name || String(i + 1))}
              onClick={() => onChange(options.map((x, j) => (j === i - 1 ? options[i]! : j === i ? options[i - 1]! : x)))}
            >
              ↑
            </Button>
            <Button size="icon" variant="ghost" aria-label={t.fields.removeOption(o.name || String(i + 1))} onClick={() => onChange(options.filter((_, j) => j !== i))}>
              <Close size={14} />
            </Button>
          </li>
        ))}
      </ol>
      <div>
        <Button
          size="sm"
          disabled={options.length >= MAX_CUSTOM_FIELD_OPTIONS}
          onClick={() => onChange([...options, { name: "", color: COLORS[options.length % COLORS.length]! }])}
        >
          {t.fields.addOption}
        </Button>
      </div>
    </fieldset>
  );
}

function NumberConfig({ unit, decimals, onChange }: { unit: string; decimals: string; onChange: (unit: string, decimals: string) => void }) {
  const t = useT(MESSAGES);
  const id = useId();
  return (
    <div className="flex flex-wrap gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-unit`} className="text-[13px] text-muted">{t.fields.unit}</label>
        <input id={`${id}-unit`} value={unit} maxLength={20} onChange={(e) => onChange(e.target.value, decimals)} className={cn(inputClass, "w-32")} aria-describedby={`${id}-unit-hint`} />
        <span id={`${id}-unit-hint`} className="text-xs text-muted">{t.fields.unitHint}</span>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-dec`} className="text-[13px] text-muted">{t.fields.decimals}</label>
        <select id={`${id}-dec`} value={decimals} onChange={(e) => onChange(unit, e.target.value)} className={cn(inputClass, "w-24")}>
          <option value="">–</option>
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={String(n)}>{n}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

const configOf = (unit: string, decimals: string) => ({ ...(unit.trim() ? { unit: unit.trim() } : {}), ...(decimals !== "" ? { decimals: Number(decimals) } : {}) });

export function NewFieldForm({ workspaceId, spaces }: { workspaceId: string; spaces: SpaceOption[] }) {
  const t = useT(MESSAGES);
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("select");
  const [optionsText, setOptionsText] = useState("");
  const [unit, setUnit] = useState("");
  const [decimals, setDecimals] = useState("");
  const [spaceIds, setSpaceIds] = useState<string[] | null>(null);
  const [result, setResult] = useState<FieldActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      const options = optionsText.split("\n").map((s) => s.trim()).filter(Boolean).map((n, i) => ({ name: n, color: COLORS[i % COLORS.length]! }));
      const r = await createFieldAction({ workspaceId, name, type, options: hasOptions(type) ? options : undefined, config: type === "number" ? configOf(unit, decimals) : undefined, spaceIds });
      setResult(r);
      if (r.ok) {
        setName("");
        setOptionsText("");
        setUnit("");
        setDecimals("");
        router.refresh();
      }
    });

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={`${id}-name`} className="text-[13px] text-muted">{t.fields.name}</label>
          <input id={`${id}-name`} value={name} required maxLength={MAX_CUSTOM_FIELD_NAME} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-type`} className="text-[13px] text-muted">{t.fields.type}</label>
          <select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value as FieldType)} className={inputClass} aria-describedby={`${id}-type-hint`}>
            {FIELD_TYPES.map((ft) => (
              <option key={ft} value={ft}>{t.fields.types[ft]}</option>
            ))}
          </select>
        </div>
      </div>
      <p id={`${id}-type-hint`} className="-mt-2 text-xs text-muted">{t.fields.typeHints[type]}</p>
      {hasOptions(type) ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-options`} className="text-[13px] text-muted">{t.fields.options}</label>
          <textarea id={`${id}-options`} value={optionsText} rows={5} onChange={(e) => setOptionsText(e.target.value)} className={cn(inputClass, "h-auto py-1.5")} aria-describedby={`${id}-options-hint`} />
          <span id={`${id}-options-hint`} className="text-xs text-muted">{t.fields.optionsHint}</span>
        </div>
      ) : null}
      {type === "number" ? <NumberConfig unit={unit} decimals={decimals} onChange={(u, d) => (setUnit(u), setDecimals(d))} /> : null}
      <SpacesChooser spaces={spaces} value={spaceIds} onChange={setSpaceIds} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{t.fields.create}</Button>
        <Status result={result} />
      </div>
    </form>
  );
}

function summaryOf(field: FieldDef, t: Messages["fields"]) {
  return `${t.types[field.type]} · ${field.spaceIds === null ? t.allSpaces : t.spacesOf(field.spaceIds.length)}`;
}

/** One field, collapsed to a line; open it to rename, change options, unit or spaces, or delete it. */
export function FieldEditor({ workspaceId, field, spaces }: { workspaceId: string; field: FieldWithCount; spaces: SpaceOption[] }) {
  const t = useT(MESSAGES);
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState(field.name);
  const [options, setOptions] = useState<OptionDraft[]>(field.options);
  const [unit, setUnit] = useState(field.config.unit ?? "");
  const [decimals, setDecimals] = useState(field.config.decimals === undefined ? "" : String(field.config.decimals));
  const [spaceIds, setSpaceIds] = useState<string[] | null>(field.spaceIds);
  const [result, setResult] = useState<FieldActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    const removed = field.options.some((o) => !options.some((n) => n.id === o.id));
    if (removed && !window.confirm(t.fields.removeOptionConfirm)) return;
    startTransition(async () => {
      const r = await updateFieldAction({
        workspaceId,
        fieldId: field.id,
        name,
        ...(hasOptions(field.type) ? { options: options.filter((o) => o.name.trim()) } : {}),
        ...(field.type === "number" ? { config: configOf(unit, decimals) } : {}),
        spaceIds,
      });
      setResult(r);
      if (r.ok) router.refresh();
    });
  };
  const remove = () => {
    if (!window.confirm(t.fields.removeConfirm(field.name, field.values))) return;
    startTransition(async () => {
      const r = await deleteFieldAction({ workspaceId, fieldId: field.id });
      if (r.ok) router.refresh();
      else setResult(r);
    });
  };

  return (
    <details className="group px-4 py-2">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-1 text-sm" aria-label={t.fields.edit(field.name)}>
        <span className="flex-1 font-medium">{field.name}</span>
        <span className="text-xs text-muted">{summaryOf(field, t.fields)}</span>
        <span className="w-36 text-right text-xs text-muted tabular-nums">{t.fields.values(field.values)}</span>
      </summary>
      <form
        className="mt-3 mb-2 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-name`} className="text-[13px] text-muted">{t.fields.name}</label>
          <input id={`${id}-name`} value={name} required maxLength={MAX_CUSTOM_FIELD_NAME} onChange={(e) => setName(e.target.value)} className={inputClass} />
          <span className="text-xs text-muted">{t.fields.types[field.type]} – {t.fields.typeFixed}</span>
        </div>
        {hasOptions(field.type) ? <OptionsEditor fieldName={field.name} options={options} onChange={setOptions} /> : null}
        {field.type === "number" ? <NumberConfig unit={unit} decimals={decimals} onChange={(u, d) => (setUnit(u), setDecimals(d))} /> : null}
        <SpacesChooser spaces={spaces} value={spaceIds} onChange={setSpaceIds} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={pending}>{t.fields.save}</Button>
          <Button variant="danger" disabled={pending} onClick={remove}>{t.fields.remove(field.name)}</Button>
          <Status result={result} />
        </div>
      </form>
    </details>
  );
}

/** Read-only line for members. */
export function FieldView({ field }: { field: FieldWithCount; spaces: SpaceOption[] }) {
  const t = useT(MESSAGES);
  return (
    <div className="flex items-center gap-3 px-4 py-2 text-sm">
      <span className="flex-1 font-medium">{field.name}</span>
      <span className="text-xs text-muted">{summaryOf(field, t.fields)}</span>
    </div>
  );
}
