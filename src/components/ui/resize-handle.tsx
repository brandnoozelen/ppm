"use client";

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/cn";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Arrow keys move the edge by this many px. */
  step: number;
  /** Which edge of its (relative) parent the handle sits on. */
  edge: "left" | "right";
  /** Width for a pointer position; the caller clamps it. */
  widthAt: (clientX: number) => number;
  /** Live width while dragging, null when the drag ends. */
  onDrag: (px: number | null) => void;
  /** Final width (drag released or key pressed); the caller clamps and saves it. */
  onCommit: (px: number) => void;
};

/**
 * Resize handle on the edge of a panel (sidebar, docked ticket panel): mouse/touch drag and, as a
 * focusable separator, the arrow keys. Home/End move the edge all the way left/right.
 */
export function ResizeHandle({ label, value, min, max, step, edge, widthAt, onDrag, onCommit }: Props) {
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let current = value;
    const move = (ev: PointerEvent) => {
      current = widthAt(ev.clientX);
      onDrag(current);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      onDrag(null);
      onCommit(current);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  // Moving the edge right widens a sidebar on the left and narrows a panel on the right.
  const sign = edge === "right" ? 1 : -1;
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by: Record<string, number> = { ArrowRight: step * sign, ArrowLeft: -step * sign };
    if (e.key in by) {
      e.preventDefault();
      onCommit(value + by[e.key]!);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      onCommit((e.key === "End") === (edge === "right") ? max : min);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={start}
      onKeyDown={onKey}
      className={cn(
        "absolute top-0 bottom-0 z-10 w-3 cursor-col-resize touch-none max-md:hidden focus-visible:outline-2 focus-visible:outline-accent after:absolute after:inset-y-0 after:left-1.5 after:w-px after:bg-transparent hover:after:bg-accent focus-visible:after:bg-accent",
        edge === "left" ? "-left-1.5" : "-right-1.5",
      )}
    />
  );
}
