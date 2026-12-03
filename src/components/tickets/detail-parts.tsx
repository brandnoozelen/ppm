"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AttachmentRow, CommentRow } from "@/db/queries/ticket-parts";
import { deleteAttachmentAction } from "@/app/(app)/[workspace]/ticket-actions";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Close, OpenOut, Plus } from "@/components/ui/icons";
import { FormatBar, handleFormatKey } from "./format-bar";
import { CommentFilePicker, CommentFiles, EmojiInsert, Reactions } from "./comment-extras";
import { Markdown } from "@/components/ui/markdown";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { decodeMentions, encodeMentions } from "@/lib/mentions";
import { relativeTime } from "@/lib/relative-time";
import { useLocale, useT } from "@/lib/i18n/client";
import { MAX_COMMENT, MAX_DESCRIPTION, MAX_SUBTASKS, MAX_TITLE } from "@/lib/limits";
import { useProjectInfo } from "./context";
import type { usePartActions } from "./use-parts";
import { attachmentUrl, dragsFiles, filesOf, pastedFiles, useTicketUpload } from "./use-upload";
import { attachmentMarkdown } from "@/lib/markdown";
import { isPreviewable } from "@/lib/file-types";
import { sectionHeading } from "./hierarchy-parts";
import deCommon from "@/lib/i18n/de/common";
import deDetail from "@/lib/i18n/de/detail";
import deExplorer from "@/lib/i18n/de/explorer";
import deHierarchy from "@/lib/i18n/de/hierarchy";

const MESSAGES = { common: deCommon, detail: deDetail, explorer: deExplorer, hierarchy: deHierarchy };

type Actions = ReturnType<typeof usePartActions>;


// ---------------------------------------------------------------------------
// Description: rendered Markdown, click to edit
// ---------------------------------------------------------------------------

export function DescriptionField({ ticketId, value, onSave }: { ticketId: string; value: string; onSave: (v: string) => void }) {
  const t = useT(MESSAGES);
  const toast = useToast();
  const { workspaceId } = useProjectInfo();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const area = useRef<HTMLTextAreaElement>(null);
  // Images (and other files) dropped or pasted in: uploaded as files of the task, then referenced
  // in the text – images show inline, other files as a download link (feedback 2026-12-03).
  const uploader = useTicketUpload(ticketId);
  const [dragOver, setDragOver] = useState(false);
  const commit = () => {
    setEditing(false);
    if (draft !== value) onSave(draft);
  };
  async function insertFiles(list: File[]) {
    if (list.length === 0) return;
    // Where the files go: the caret while editing, otherwise the end of the text.
    const caret = editing ? (area.current?.selectionStart ?? draft.length) : null;
    const rows = await uploader.upload(list);
    if (rows.length === 0) return;
    const md = rows.map((r) => attachmentMarkdown({ fileName: r.fileName, url: attachmentUrl(workspaceId, r.key), image: isPreviewable(r.mime) })).join("\n");
    const place = (text: string, at: number) => {
      const before = text.slice(0, at);
      const after = text.slice(at);
      return `${before}${before && !before.endsWith("\n") ? "\n" : ""}${md}${after && !after.startsWith("\n") ? "\n" : ""}${after}`;
    };
    if (caret !== null) {
      setDraft((d) => {
        const next = place(d, Math.min(caret, d.length));
        if (next.length > MAX_DESCRIPTION) {
          toast({ message: t.detail.descriptionFull, tone: "error" });
          return d;
        }
        return next;
      });
    } else {
      const next = value ? `${value}\n\n${md}` : md;
      if (next.length > MAX_DESCRIPTION) toast({ message: t.detail.descriptionFull, tone: "error" });
      else onSave(next);
    }
  }
  return (
    <div
      className={cn("relative flex flex-col gap-1 rounded-[var(--radius-field)]", dragOver && "ring-2 ring-accent ring-offset-4 ring-offset-surface")}
      data-drop-zone
      onDragOver={(e) => {
        if (!dragsFiles(e.dataTransfer)) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!dragsFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        void insertFiles(filesOf(e.dataTransfer));
      }}
    >
      {dragOver ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[var(--radius-field)] bg-accent-soft/90 text-sm font-medium text-accent-strong">
          {t.detail.dropIntoDescription}
        </div>
      ) : null}
      <div className="flex items-center justify-between">
        <span id="desc-label" className={sectionHeading}>{t.detail.description}</span>
        <span className="flex items-center gap-2">
          {uploader.busy ? <span className="text-xs text-muted" aria-live="polite">{t.detail.uploadingShort}</span> : null}
          {editing ? <span className={cn("text-xs tabular-nums", draft.length > MAX_DESCRIPTION * 0.9 ? "text-prio-high-ink" : "text-muted")}>{draft.length}/{MAX_DESCRIPTION}</span> : null}
        </span>
      </div>
      {editing ? (
        // Saved when the focus leaves field and toolbar together (the toolbar keeps the field open).
        <div
          className="flex flex-col gap-1"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit();
          }}
        >
          <FormatBar area={area} value={draft} onChange={setDraft} />
          <textarea
            ref={area}
            aria-labelledby="desc-label"
            aria-label={t.detail.description}
            autoFocus
            value={draft}
            maxLength={MAX_DESCRIPTION}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={(e) => {
              const pasted = pastedFiles(e.clipboardData);
              if (pasted.length === 0) return;
              e.preventDefault();
              void insertFiles(pasted);
            }}
            onKeyDown={(e) => {
              if (handleFormatKey(e, draft, setDraft)) return;
              if (e.key === "Escape") {
                e.stopPropagation();
                commit();
              }
            }}
            placeholder={t.detail.descriptionPlaceholder}
            className="field-sizing-content min-h-28 resize-y rounded-[var(--radius-field)] border border-accent bg-content p-2 text-sm placeholder:text-muted"
          />
          <p className="text-xs text-muted">{t.detail.markdownHint}</p>
        </div>
      ) : (
        // A div, not a button: the description can hold links and images, which must stay clickable.
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) return;
            setDraft(value);
            setEditing(true);
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            setDraft(value);
            setEditing(true);
          }}
          aria-label={value ? t.detail.editDescription : t.detail.addDescription}
          className="-mx-2 min-h-12 cursor-text rounded-[var(--radius-field)] border border-transparent p-2 text-left text-sm hover:border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]"
        >
          {value ? <Markdown source={value} /> : <span className="text-sm text-muted">{t.detail.addDescription}</span>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Subtasks
// ---------------------------------------------------------------------------

/** The checklist (table `subtask`). `canConvert`: items can become tickets of type subtask (stories and tasks). */
export function Subtasks({ subtasks, actions, canConvert }: { subtasks: Parts["subtasks"]; actions: Actions; canConvert: boolean }) {
  const t = useT(MESSAGES);
  const [title, setTitle] = useState("");
  const full = subtasks.length >= MAX_SUBTASKS;
  const done = subtasks.filter((s) => s.done).length;
  return (
    <section aria-labelledby="subtasks-heading" className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <h3 id="subtasks-heading" className={sectionHeading}>{t.detail.subtasks}</h3>
        <span className="text-xs text-muted tabular-nums" aria-label={t.detail.subtaskProgress(done, subtasks.length)}>
          {done}/{subtasks.length} · {subtasks.length}/{MAX_SUBTASKS}
        </span>
      </div>
      <ul className="flex flex-col">
        {subtasks.map((s) => (
          <SubtaskItem key={s.id} subtask={s} actions={actions} canConvert={canConvert} />
        ))}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = title.trim();
          if (!t || full) return;
          actions.addSubtask.mutate(t);
          setTitle("");
        }}
      >
        <label htmlFor="new-subtask" className="sr-only">{t.detail.newSubtask}</label>
        <input
          id="new-subtask"
          value={title}
          maxLength={MAX_TITLE}
          disabled={full}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={full ? t.detail.subtasksFull : t.detail.newSubtaskPlaceholder}
          className="h-8 flex-1 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm placeholder:text-muted disabled:opacity-60"
        />
        <Button type="submit" size="sm" disabled={full || !title.trim()} aria-label={t.detail.newSubtask}>
          <Plus size={14} />
        </Button>
      </form>
    </section>
  );
}

type Parts = import("./use-parts").Parts;

function SubtaskItem({ subtask, actions, canConvert }: { subtask: Parts["subtasks"][number]; actions: Actions; canConvert: boolean }) {
  const t = useT(MESSAGES);
  const toast = useToast();
  const { project } = useProjectInfo();
  const [title, setTitle] = useState(subtask.title);
  // Local echo so the checkbox flips instantly; resyncs when the server state changes.
  const [done, setDone] = useState(subtask.done);
  const [serverDone, setServerDone] = useState(subtask.done);
  if (subtask.done !== serverDone) {
    setServerDone(subtask.done);
    setDone(subtask.done);
  }
  const id = useId();
  return (
    <li className="group flex items-center gap-2 rounded-[var(--radius-badge)] px-1 hover:bg-hover">
      <input
        id={id}
        type="checkbox"
        checked={done}
        onChange={(e) => {
          setDone(e.target.checked);
          actions.toggleSubtask.mutate({ id: subtask.id, done: e.target.checked });
        }}
        aria-label={t.detail.subtaskDone(subtask.title)}
        className="size-4 accent-[var(--accent)]"
      />
      <input
        value={title}
        maxLength={MAX_TITLE}
        aria-label={t.detail.subtaskTitle}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          const t = title.trim();
          if (t && t !== subtask.title) actions.renameSubtask.mutate({ id: subtask.id, title: t });
          else setTitle(subtask.title);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className={cn("h-8 min-w-0 flex-1 bg-transparent text-sm", done && "text-muted line-through")}
      />
      {canConvert ? (
        <button
          type="button"
          onClick={() =>
            actions.convertSubtask.mutate(subtask.id, {
              onSuccess: (row) => toast({ message: t.hierarchy.converted(`${project.key}-${row.number}`), tone: "success" }),
            })
          }
          aria-label={t.hierarchy.convertItem(subtask.title)}
          title={t.hierarchy.convert}
          className="rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
        >
          <OpenOut size={12} />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => actions.removeSubtask.mutate(subtask.id)}
        aria-label={t.detail.removeSubtask(subtask.title)}
        className="rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
      >
        <Close size={12} />
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Comments with @mentions
// ---------------------------------------------------------------------------

export function Comments({ ticketId, comments, attachments, actions }: { ticketId: string; comments: CommentRow[]; attachments: AttachmentRow[]; actions: Actions }) {
  const t = useT(MESSAGES);
  const { currentUserId } = useProjectInfo();
  return (
    <div className="flex flex-col gap-4">
      {comments.length === 0 ? <p className="text-xs text-muted">{t.detail.noComments}</p> : null}
      <ol className="flex flex-col gap-4">
        {comments
          .filter((c) => !c.parentId)
          .map((c) => (
            <CommentItem key={c.id} ticketId={ticketId} comment={c} mine={c.authorId === currentUserId} actions={actions} attachments={attachments} replies={comments.filter((r) => r.parentId === c.id)} />
          ))}
      </ol>
      {/* Stays at the bottom of the scrolling column while the history scrolls under it (like ClickUp). */}
      <div className="sticky bottom-0 z-10 bg-surface pt-1 pb-1">
        <CommentComposer ticketId={ticketId} onSubmit={(body, attachmentIds) => actions.addComment.mutate({ body, attachmentIds })} pending={actions.addComment.isPending} />
      </div>
    </div>
  );
}

/** A comment with its reactions and – for a top-level comment – its replies (Sprint 11e). */
function CommentItem({ ticketId, comment, mine, actions, attachments, replies }: { ticketId: string; comment: CommentRow; mine: boolean; actions: Actions; attachments: AttachmentRow[]; replies?: CommentRow[] }) {
  const t = useT(MESSAGES);
  const locale = useLocale();
  const { currentUserId } = useProjectInfo();
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);
  return (
    <li className="flex gap-2">
      <Avatar user={{ id: comment.authorId, name: comment.authorName, image: comment.authorImage }} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <span className="font-semibold">{comment.authorName}</span>{" "}
          <span className="text-muted">
            · <time dateTime={comment.createdAt}>{relativeTime(comment.createdAt, undefined, locale)}</time>
            {comment.editedAt ? ` · ${t.detail.edited}` : ""}
          </span>
        </p>
        {editing ? (
          <CommentComposer
            initial={comment.body}
            submitLabel={t.common.save}
            onCancel={() => setEditing(false)}
            onSubmit={(body) => {
              actions.editComment.mutate({ id: comment.id, body });
              setEditing(false);
            }}
          />
        ) : (
          <>
            <Markdown source={comment.body} className="mt-0.5" />
            <CommentFiles files={attachments.filter((a) => a.commentId === comment.id)} />
          </>
        )}
        {editing ? null : <Reactions comment={comment} onToggle={(emoji) => actions.reactComment.mutate({ id: comment.id, emoji, userId: currentUserId })} />}
        {!editing ? (
          <div className="mt-1 flex gap-3 text-xs text-muted">
            {replies ? (
              <button type="button" aria-expanded={replying} className="hover:text-text hover:underline" onClick={() => setReplying((r) => !r)} aria-label={t.detail.replyTo(comment.authorName)}>
                {t.detail.reply}
              </button>
            ) : null}
            {mine ? (
              <>
                <button type="button" className="hover:text-text hover:underline" onClick={() => setEditing(true)}>{t.detail.edit}</button>
                <button type="button" className="hover:text-text hover:underline" onClick={() => actions.removeComment.mutate(comment.id)}>{t.common.delete}</button>
              </>
            ) : null}
          </div>
        ) : null}
        {replies && (replies.length > 0 || replying) ? (
          <div className="mt-3 flex flex-col gap-3 border-l-2 border-border-subtle pl-3">
            {replies.length > 0 ? (
              <ol aria-label={t.detail.repliesTo(comment.authorName)} className="flex flex-col gap-3">
                {replies.map((r) => (
                  <CommentItem key={r.id} ticketId={ticketId} comment={r} mine={r.authorId === currentUserId} actions={actions} attachments={attachments} />
                ))}
              </ol>
            ) : null}
            {replying ? (
              <CommentComposer
                ticketId={ticketId}
                autoFocus
                label={t.detail.replyTo(comment.authorName)}
                submitLabel={t.detail.reply}
                onCancel={() => setReplying(false)}
                onSubmit={(body, attachmentIds) => {
                  actions.addComment.mutate({ body, parentId: comment.id, attachmentIds });
                  setReplying(false);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Textarea with @-autocomplete; mentions are stored as @[Name](userId). */
export function CommentComposer({
  onSubmit,
  pending,
  initial = "",
  submitLabel,
  onCancel,
  label,
  autoFocus,
  ticketId,
}: {
  /** With it, files can be attached (not when editing a comment). */
  ticketId?: string;
  /** Name of the field (default "Kommentar schreiben"). */
  label?: string;
  autoFocus?: boolean;
  onSubmit: (body: string, attachmentIds: string[]) => void;
  pending?: boolean;
  initial?: string;
  submitLabel?: string;
  onCancel?: () => void;
}) {
  const t = useT(MESSAGES);
  const { members, workspaceId } = useProjectInfo();
  // The composer shows "@Name"; picked people are remembered and become tokens on send (src/lib/mentions.ts).
  const [decoded] = useState(() => decodeMentions(initial));
  // Files uploaded for this comment, linked to it on send (Sprint 11e).
  const [files, setFiles] = useState<AttachmentRow[]>([]);
  // Button, drag & drop and paste (e.g. a screenshot) all upload the same way (feedback 2026-12-03).
  const canAttach = Boolean(ticketId) && !initial;
  const uploader = useTicketUpload(ticketId ?? "");
  const [dragOver, setDragOver] = useState(false);
  const addFiles = async (list: File[]) => {
    if (!canAttach || list.length === 0) return;
    const done = await uploader.upload(list);
    if (done.length) setFiles((prev) => [...prev, ...done]);
  };
  const [body, setBody] = useState(decoded.text);
  const mentions = useRef(decoded.mentions);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  // Caret position to restore right after the next commit – before further key presses are handled.
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingCaret.current === null || !area.current) return;
    area.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [body]);

  const matches = query ? members.filter((m) => m.name.toLowerCase().includes(query.text.toLowerCase())).slice(0, 6) : [];
  const open = Boolean(query) && matches.length > 0;

  function detect(value: string, caret: number) {
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)@([\p{L}\p{N}._-]{0,30})$/u);
    setQuery(m ? { start: caret - m[2]!.length - 1, text: m[2]! } : null);
    setActive(0);
  }

  function insert(member: { id: string; name: string }) {
    if (!query) return;
    const caret = area.current?.selectionStart ?? body.length;
    mentions.current.set(member.name, member.id);
    const token = `@${member.name} `;
    const next = body.slice(0, query.start) + token + body.slice(caret);
    pendingCaret.current = query.start + token.length;
    setBody(next);
    setQuery(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (handleFormatKey(e, body, setBody)) return;
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insert(matches[active]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
    if (e.key === "Escape" && onCancel) {
      e.stopPropagation();
      onCancel();
    }
  }

  function submit() {
    const t = body.trim();
    // Files alone are a comment too (feedback 2026-12-03); not while one is still uploading.
    if ((!t && files.length === 0) || uploader.busy) return;
    onSubmit(encodeMentions(t, mentions.current), files.map((f) => f.id));
    if (!initial) {
      setBody("");
      setFiles([]);
      mentions.current = new Map();
    }
  }

  return (
    <div
      className={cn("relative flex flex-col gap-1 rounded-[var(--radius-field)] border border-border bg-content p-2 focus-within:border-accent", dragOver && "border-accent ring-2 ring-accent")}
      data-drop-zone={canAttach ? "" : undefined}
      onDragOver={(e) => {
        if (!canAttach || !dragsFiles(e.dataTransfer)) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!canAttach || !dragsFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        void addFiles(filesOf(e.dataTransfer));
      }}
    >
      {dragOver ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[var(--radius-field)] bg-accent-soft/90 text-sm font-medium text-accent-strong">
          {t.detail.dropFiles}
        </div>
      ) : null}
      <label htmlFor={`${listId}-input`} className="sr-only">{label ?? t.detail.commentLabel}</label>
      <FormatBar area={area} value={body} onChange={setBody} />
      <textarea
        ref={area}
        id={`${listId}-input`}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        value={body}
        autoFocus={autoFocus}
        maxLength={MAX_COMMENT}
        rows={2}
        placeholder={t.detail.commentPlaceholder}
        onChange={(e) => {
          setBody(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          const pasted = pastedFiles(e.clipboardData);
          if (!canAttach || pasted.length === 0) return;
          e.preventDefault();
          void addFiles(pasted);
        }}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        className="field-sizing-content min-h-16 w-full resize-y rounded-[var(--radius-badge)] bg-transparent px-1 text-sm placeholder:text-muted"
      />
      {open ? (
        <ul id={listId} role="listbox" aria-label={t.detail.mentionList} className="absolute top-full left-0 z-20 mt-1 w-64 rounded-[var(--radius-card)] border border-border bg-surface p-1 shadow-float">
          {matches.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                insert(m);
              }}
              className={cn("flex cursor-pointer items-center gap-2 rounded-[var(--radius-badge)] px-2 py-1.5 text-sm", i === active && "bg-hover")}
            >
              <Avatar user={m} size="sm" />
              {m.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs text-muted">
          <EmojiInsert
            onPick={(emoji) => {
              const el = area.current;
              const start = el?.selectionStart ?? body.length;
              const end = el?.selectionEnd ?? body.length;
              pendingCaret.current = start + emoji.length;
              setBody(body.slice(0, start) + emoji + body.slice(end));
              el?.focus();
            }}
          />
          {canAttach ? (
            <CommentFilePicker
              files={files}
              busy={uploader.busy}
              onPick={(list) => void addFiles(list)}
              onRemove={(file) => {
                setFiles((prev) => prev.filter((f) => f.id !== file.id));
                void deleteAttachmentAction({ workspaceId, attachmentId: file.id });
              }}
            />
          ) : null}
          {t.detail.commentHint}
        </span>
        <div className="flex gap-2">
          {onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>{t.common.cancel}</Button> : null}
          <Button size="sm" variant="primary" disabled={pending || uploader.busy || (!body.trim() && files.length === 0)} onClick={submit}>
            {submitLabel ?? t.detail.send}
          </Button>
        </div>
      </div>
    </div>
  );
}
