"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Close, Paperclip } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { ACCEPTED_EXTENSIONS, isPreviewable } from "@/lib/file-types";
import { MAX_FILE_BYTES } from "@/lib/limits";
import { useT } from "@/lib/i18n/client";
import { REACTIONS, TEXT_EMOJI } from "@/lib/reactions";
import type { AttachmentRow, CommentRow } from "@/db/queries/ticket-parts";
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

const fileUrl = (workspaceId: string, a: AttachmentRow, download = false) => `/api/w/${workspaceId}/attachments/${a.key}${download ? "?download=1" : ""}`;

/**
 * Files for a comment (Sprint 11e): uploaded right away as files of the task, sent along with the
 * comment (it links them). The chips can be removed before sending.
 */
export function CommentFilePicker({ ticketId, files, onFiles, onRemove }: { ticketId: string; files: AttachmentRow[]; onFiles: (files: AttachmentRow[]) => void; onRemove: (file: AttachmentRow) => void }) {
  const t = useT(MESSAGES);
  const { workspaceId } = useProjectInfo();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(list: File[]) {
    setBusy(true);
    const done: AttachmentRow[] = [];
    for (const file of list) {
      if (file.size > MAX_FILE_BYTES) {
        toast({ message: t.detail.fileTooLarge(file.name, `${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB`), tone: "error" });
        continue;
      }
      const res = await fetch(`/api/w/${workspaceId}/tickets/${ticketId}/attachments`, {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      }).catch(() => null);
      if (res?.ok) done.push((await res.json()) as AttachmentRow);
      else {
        const err = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast({ message: `${file.name}: ${err?.error?.message ?? t.detail.actionFailed}`, tone: "error" });
      }
    }
    setBusy(false);
    if (done.length) onFiles(done);
  }
  return (
    <>
      <button
        type="button"
        aria-label={t.detail.attachToComment}
        title={t.detail.attachToComment}
        disabled={busy}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => input.current?.click()}
        className="flex size-7 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:bg-hover hover:text-text disabled:opacity-50"
      >
        <Paperclip size={14} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPTED_EXTENSIONS.join(",")}
        onChange={(e) => {
          void upload([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {busy ? <span className="text-xs text-muted">{t.detail.uploadingShort}</span> : null}
      {files.map((f) => (
        <span key={f.id} className="inline-flex max-w-48 items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs">
          <span className="truncate">{f.fileName}</span>
          <button type="button" onClick={() => onRemove(f)} aria-label={t.detail.removeAttachment(f.fileName)} className="rounded-full px-0.5 text-muted hover:text-text">
            <Close size={10} />
          </button>
        </span>
      ))}
    </>
  );
}

/** The files sent with a comment: thumbnails for images, links for everything else. */
export function CommentFiles({ files }: { files: AttachmentRow[] }) {
  const t = useT(MESSAGES);
  const { workspaceId } = useProjectInfo();
  if (files.length === 0) return null;
  return (
    <ul aria-label={t.detail.commentFiles} className="mt-1 flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id}>
          <a href={fileUrl(workspaceId, f, !isPreviewable(f.mime))} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 rounded-[var(--radius-badge)] border border-border-subtle px-2 py-1 text-xs hover:bg-hover">
            {isPreviewable(f.mime) ? (
              // eslint-disable-next-line @next/next/no-img-element -- member-only API route, no optimizer
              <img src={fileUrl(workspaceId, f)} alt="" className="size-8 rounded object-cover" />
            ) : (
              <Paperclip size={12} className="shrink-0 text-muted" />
            )}
            <span className="max-w-40 truncate">{f.fileName}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
