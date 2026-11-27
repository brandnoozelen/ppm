"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { REACTIONS, TEXT_EMOJI } from "@/lib/reactions";
import type { CommentRow } from "@/db/queries/ticket-parts";
import { useProjectInfo } from "./context";
import deDetail from "@/lib/i18n/de/detail";

const MESSAGES = { detail: deDetail };

// Emoji on comments (feedback 2026-11-27, Sprint 11e): reactions under a comment and an emoji picker
// for the comment text. Part of the task window's chunk (loaded on demand).

/** A small popover with a grid of emoji; Escape or a click outside closes it. */
function EmojiPopover({ label, trigger, emoji, onPick, triggerClassName }: { label: string; trigger: ReactNode; emoji: readonly string[]; onPick: (emoji: string) => void; triggerClassName: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div ref={box} className="relative inline-flex">
      <button type="button" aria-label={label} title={label} aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)} className={triggerClassName}>
        {trigger}
      </button>
      {open ? (
        <div
          role="group"
          aria-label={label}
          className="absolute bottom-full left-0 z-30 mb-1 grid w-max grid-cols-8 gap-0.5 rounded-[var(--radius-card)] border border-border bg-surface p-1.5 shadow-float"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          {emoji.map((x, i) => (
            <button
              key={x}
              type="button"
              autoFocus={i === 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(x);
                setOpen(false);
              }}
              className="flex size-8 items-center justify-center rounded-[var(--radius-badge)] text-lg hover:bg-hover"
            >
              {x}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Emoji button of the comment field: inserts at the caret. */
export function EmojiInsert({ onPick }: { onPick: (emoji: string) => void }) {
  const t = useT(MESSAGES);
  return <EmojiPopover label={t.detail.insertEmoji} trigger="😊" emoji={TEXT_EMOJI} onPick={onPick} triggerClassName="flex size-7 items-center justify-center rounded-[var(--radius-badge)] text-base grayscale hover:bg-hover hover:grayscale-0" />;
}

/** Reactions under a comment: chips with the count (yours highlighted) and "+" for another one. */
export function Reactions({ comment, onToggle }: { comment: CommentRow; onToggle: (emoji: string) => void }) {
  const t = useT(MESSAGES);
  const { currentUserId, members } = useProjectInfo();
  const nameOf = (id: string) => (id === currentUserId ? t.detail.you : (members.find((m) => m.id === id)?.name ?? "?"));
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {comment.reactions.map((r) => {
        const mine = r.userIds.includes(currentUserId);
        return (
          <button
            key={r.emoji}
            type="button"
            aria-pressed={mine}
            title={r.userIds.map(nameOf).join(", ")}
            aria-label={t.detail.reaction(r.emoji, r.userIds.map(nameOf).join(", "))}
            onClick={() => onToggle(r.emoji)}
            className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums", mine ? "border-accent bg-accent-soft text-accent-strong" : "border-border hover:bg-hover")}
          >
            <span aria-hidden>{r.emoji}</span>
            {r.userIds.length}
          </button>
        );
      })}
      <EmojiPopover
        label={t.detail.addReaction}
        trigger={<span aria-hidden>☺︎+</span>}
        emoji={REACTIONS}
        onPick={onToggle}
        triggerClassName="inline-flex h-6 items-center rounded-full px-1.5 text-xs text-muted hover:bg-hover hover:text-text"
      />
    </div>
  );
}
