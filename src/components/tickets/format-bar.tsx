"use client";

import type { RefObject } from "react";
import { flushSync } from "react-dom";
import { BoldIcon, BulletsIcon, CodeIcon, HeadingIcon, ItalicIcon, LinkIcon, NumbersIcon, StrikeIcon, UnderlineIcon } from "@/components/ui/format-icons";
import type { Icon } from "@/components/ui/icons";
import { applyFormat, formatForKey, type Format } from "@/lib/format-text";
import { useT } from "@/lib/i18n/client";
import deDetail from "@/lib/i18n/de/detail";

const MESSAGES = { detail: deDetail };

const BUTTONS: Array<{ format: Format; icon: Icon; key?: string }> = [
  { format: "bold", icon: BoldIcon, key: "B" },
  { format: "italic", icon: ItalicIcon, key: "I" },
  { format: "underline", icon: UnderlineIcon, key: "U" },
  { format: "strike", icon: StrikeIcon },
  { format: "code", icon: CodeIcon },
  { format: "heading", icon: HeadingIcon },
  { format: "ul", icon: BulletsIcon },
  { format: "ol", icon: NumbersIcon },
  { format: "link", icon: LinkIcon },
];

/** Applies a format to the textarea's selection and puts the selection back on the new text. */
export function formatTextarea(area: HTMLTextAreaElement | null, value: string, onChange: (value: string) => void, format: Format) {
  if (!area) return;
  const r = applyFormat(value, area.selectionStart, area.selectionEnd, format);
  // Commit the new text right away, so the selection lands before the next key press.
  flushSync(() => onChange(r.value));
  area.focus();
  area.setSelectionRange(r.start, r.end);
}

/** Ctrl/⌘ + B, I, U inside the textarea; returns true when it handled the key. */
export function handleFormatKey(e: React.KeyboardEvent<HTMLTextAreaElement>, value: string, onChange: (value: string) => void): boolean {
  const format = formatForKey(e);
  if (!format) return false;
  e.preventDefault();
  formatTextarea(e.currentTarget, value, onChange, format);
  return true;
}

/**
 * Formatting toolbar above a textarea (feedback 2026-11-27, Sprint 11d): writes light Markdown, so the
 * text stays plain and the ClickUp-compatible API keeps working. Buttons keep the focus in the field.
 */
export function FormatBar({ area, value, onChange }: { area: RefObject<HTMLTextAreaElement | null>; value: string; onChange: (value: string) => void }) {
  const t = useT(MESSAGES);
  return (
    <div role="toolbar" aria-label={t.detail.formatBar} className="flex flex-wrap items-center gap-0.5">
      {BUTTONS.map(({ format, icon: Glyph, key }) => {
        const label = t.detail.formats[format] + (key ? ` (${t.detail.formatKey(key)})` : "");
        return (
          <button
            key={format}
            type="button"
            title={label}
            aria-label={label}
            // Keep the caret and selection in the text field.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => formatTextarea(area.current, value, onChange, format)}
            className="flex size-7 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:bg-hover hover:text-text"
          >
            <Glyph size={14} />
          </button>
        );
      })}
    </div>
  );
}
