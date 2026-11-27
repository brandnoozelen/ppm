"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FieldDef, FieldValue } from "@/lib/custom-fields";
import { MAX_TITLE } from "@/lib/limits";
import { FieldInput } from "./custom-fields";

// Loaded on demand (next/dynamic) when a cell of the list is edited (feedback 2026-11-27, Sprint 11b),
// so the space page stays within the JS budget.

/** Closes when the focus leaves the editor or on Escape; focuses its first control when it opens. */
function EditorShell({ onDone, children }: { onDone: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }, []);
  return (
    <div
      ref={box}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget as Node | null)) onDone();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // The open task dialog must not close as well.
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
      className="min-w-0"
    >
      {children}
    </div>
  );
}

/** A custom field cell in edit mode: the same input as in the task window. */
export function FieldCellEditor({ field, value, label, onSave, onDone }: { field: FieldDef; value: FieldValue | undefined; label: string; onSave: (value: FieldValue | null) => void; onDone: () => void }) {
  // The input saves on blur and again when it unmounts with a draft; send each value only once.
  const last = useRef(JSON.stringify(value ?? null));
  const save = (v: FieldValue | null) => {
    const json = JSON.stringify(v);
    if (json === last.current) return;
    last.current = json;
    onSave(v);
    if (field.type === "select") onDone();
  };
  return (
    <EditorShell onDone={onDone}>
      <FieldInput field={field} value={value} label={label} onSave={save} />
    </EditorShell>
  );
}

/** The task title as a text box in the list: Enter or leaving saves, Escape keeps the old title. */
export function TitleEditor({ value, label, onSave, onDone }: { value: string; label: string; onSave: (title: string) => void; onDone: () => void }) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  const commit = () => {
    const title = draft.trim();
    if (!cancelled.current && title && title !== value) onSave(title);
    onDone();
  };
  return (
    <input
      autoFocus
      value={draft}
      maxLength={MAX_TITLE}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="h-7 w-full min-w-0 rounded-[var(--radius-badge)] border border-accent bg-content px-1.5 text-sm font-medium"
    />
  );
}
