"use client";

// Docked ticket panel (per-person choice, src/lib/ticket-view.ts): sits on the right below the top
// bar, the list stays visible and usable. The left edge is a resize handle (mouse/touch and arrow
// keys); the width is saved per person. Not modal: no focus trap, Esc inside closes it.

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Close } from "@/components/ui/icons";
import { useT } from "@/lib/i18n/client";
import { clampPanelWidth, PANEL_MAX, PANEL_MIN, PANEL_STEP } from "@/lib/ticket-view";
import deCommon from "@/lib/i18n/de/common";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { common: deCommon, ticket: deTicket };

const WIDE = "(min-width: 768px)";
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** md and up: room for a docked panel next to the list (server render: no). */
export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
}

type Props = {
  title: string;
  width: number;
  onWidthChange: (px: number) => void;
  onClose: () => void;
  /** Buttons next to "close" (e.g. switch to the big window). */
  actions?: ReactNode;
  children: ReactNode;
};

export function TicketPanel({ title, width, onWidthChange, onClose, actions, children }: Props) {
  const t = useT(MESSAGES);
  // While dragging, the width follows the pointer; afterwards it comes from the saved preference.
  const [drag, setDrag] = useState<number | null>(null);
  const live = drag ?? width;
  const [top, setTop] = useState(0);
  const ref = useRef<HTMLElement>(null);

  // Below the top bar, and the page content makes room for the panel instead of hiding under it.
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const place = () => setTop(main.getBoundingClientRect().top);
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    main.style.paddingRight = `${live}px`;
    return () => {
      main.style.paddingRight = "";
    };
  }, [live]);
  // Focus moves into the panel when a ticket opens (like the dialog), so the keys work right away.
  useEffect(() => {
    ref.current?.focus();
  }, [title]);

  const commit = (px: number) => {
    setDrag(null);
    onWidthChange(clampPanelWidth(px, window.innerWidth));
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let current = live;
    const move = (ev: PointerEvent) => {
      current = clampPanelWidth(window.innerWidth - ev.clientX, window.innerWidth);
      setDrag(current);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      commit(current);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const onHandleKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: PANEL_STEP, ArrowRight: -PANEL_STEP } as Record<string, number>;
    if (e.key in by) {
      e.preventDefault();
      commit(live + by[e.key]!);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      commit(e.key === "Home" ? PANEL_MAX : PANEL_MIN);
    }
  };

  return (
    <aside
      ref={ref}
      data-ticket-panel
      tabIndex={-1}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          onClose();
        }
      }}
      style={{ width: live, top }}
      className="fixed right-0 bottom-0 z-30 flex flex-col border-l border-border bg-surface text-text shadow-float outline-none"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t.ticket.panelWidth}
        aria-valuemin={PANEL_MIN}
        aria-valuemax={PANEL_MAX}
        aria-valuenow={live}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={onHandleKey}
        className="absolute top-0 bottom-0 -left-1.5 w-3 cursor-col-resize touch-none focus-visible:outline-2 focus-visible:outline-accent after:absolute after:inset-y-0 after:left-1.5 after:w-px after:bg-transparent hover:after:bg-accent focus-visible:after:bg-accent"
      />
      <div className="flex items-center justify-end gap-1 px-4 pt-3">
        {actions}
        <button type="button" onClick={onClose} aria-label={t.common.close} className="rounded-[var(--radius-badge)] p-1 text-muted hover:bg-hover hover:text-text">
          <Close />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-1">{children}</div>
    </aside>
  );
}
