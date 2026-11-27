"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Grip } from "@/components/ui/icons";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { clampColumnWidth, COLUMN_MAX, COLUMN_MIN, COLUMN_STEP } from "@/lib/list-layout";
import deList from "@/lib/i18n/de/list";

const MESSAGES = { list: deList };

// Column headers of the list (feedback 2026-11-27, Sprint 11c): drag a header by its grip onto another to
// move the column, drag its right edge for the width; with the keyboard, ←/→ on the grip move it and ←/→ on the
// edge change the width. Loaded with next/dynamic to keep the space page within the JS budget.

/** The column being dragged (one drag at a time, so module state is enough). */
let dragging: string | null = null;

type Props = {
  id: string;
  label: string;
  className?: string;
  /** Saved width in px; undefined = the default of the column. */
  width?: number;
  index: number;
  count: number;
  onMove: (id: string, index: number) => void;
  onWidth: (id: string, px: number) => void;
};

export function ColumnHeader({ id, label, className, width, index, count, onMove, onWidth }: Props) {
  const t = useT(MESSAGES);
  const th = useRef<HTMLTableCellElement>(null);
  const [live, setLive] = useState<number | null>(null);
  const [measured, setMeasured] = useState(width ?? 120);
  const [over, setOver] = useState<"before" | "after" | null>(null);
  useLayoutEffect(() => {
    if (th.current && !width) setMeasured(Math.round(th.current.getBoundingClientRect().width));
  }, [width]);
  const shown = live ?? width;
  return (
    <th
      ref={th}
      scope="col"
      // The header's name is the column, not the grip and edge inside it.
      aria-label={label}
      title={label}
      onDragOver={(e) => {
        if (!dragging || dragging === id) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        setOver(e.clientX > r.left + r.width / 2 ? "after" : "before");
      }}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => {
        e.preventDefault();
        const from = dragging;
        dragging = null;
        setOver(null);
        if (!from || from === id) return;
        onMove(from, index + (over === "after" ? 1 : 0));
      }}
      style={shown ? { width: shown, minWidth: shown, maxWidth: shown } : undefined}
      className={cn(
        "group/col relative hidden truncate py-2 pr-2 text-left text-xs font-medium text-muted md:table-cell",
        !shown && className,
        over === "before" && "shadow-[inset_2px_0_0_var(--accent)]",
        over === "after" && "shadow-[inset_-2px_0_0_var(--accent)]",
      )}
    >
      <span className="inline-flex max-w-full items-center gap-1">
        <button
          type="button"
          draggable
          onDragStart={(e) => {
            dragging = id;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", label);
            if (th.current) e.dataTransfer.setDragImage(th.current, 12, 12);
          }}
          onDragEnd={() => {
            dragging = null;
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" && index > 0) {
              e.preventDefault();
              onMove(id, index - 1);
            } else if (e.key === "ArrowRight" && index < count - 1) {
              e.preventDefault();
              onMove(id, index + 1);
            }
          }}
          aria-label={t.list.moveColumn(label)}
          aria-keyshortcuts="ArrowLeft ArrowRight"
          className="shrink-0 cursor-grab rounded-[var(--radius-badge)] opacity-0 group-hover/col:opacity-100 hover:text-text focus-visible:opacity-100"
        >
          <Grip size={12} />
        </button>
        <span className="truncate">{label}</span>
      </span>
      <ResizeHandle
        label={t.list.columnWidth(label)}
        value={shown ?? measured}
        min={COLUMN_MIN}
        max={COLUMN_MAX}
        step={COLUMN_STEP}
        edge="right"
        widthAt={(x) => clampColumnWidth(x - (th.current?.getBoundingClientRect().left ?? 0))}
        onDrag={setLive}
        onCommit={(px) => onWidth(id, clampColumnWidth(px))}
      />
    </th>
  );
}
