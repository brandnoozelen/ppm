"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createLabelAction } from "@/app/(app)/[workspace]/ticket-actions";
import type { TicketSource } from "@/db/queries/integrations";
import type { LabelRow } from "@/db/queries/labels";
import type { TicketRow } from "@/db/queries/tickets";
import { Calendar, OpenOut } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/relative-time";
import { useLocale, useT } from "@/lib/i18n/client";
import { describeTaskActivity } from "@/lib/activity-text";
import { PROVIDER_NAMES } from "@/lib/integrations/providers";
import { MAX_TITLE } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";
import type { TicketPatch } from "@/lib/validation/ticket";
import { useProjectInfo } from "./context";
import { useShell } from "@/components/shell/shell-context";
import { usePrefs } from "@/components/shell/prefs-context";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { clampSideWidth, PANEL_STEP, SIDE_MAX, SIDE_MIN } from "@/lib/ticket-view";
import { dueBucket, todayInBerlin } from "./list-model";
import { AssigneePicker, PriorityPicker, StatusPicker } from "./pickers";
import { relativeDue } from "./ticket-ui";
import { TypeIcon } from "./type-icon";
import { Attachments } from "./attachments";
import { Comments, DescriptionField, Subtasks } from "./detail-parts";
import { ChildTickets, HierarchyFields, ParentLink } from "./hierarchy-parts";
import { TicketMenu } from "./ticket-menu";
import { ExtraAssignees, GroupAssignees, Responsibles } from "./people-parts";
import { CustomFieldRows } from "./custom-fields";
import { ListField } from "./list-field";
import { TimingField } from "./timing-field";
import { usePartActions, useParts } from "./use-parts";
import { dragsFiles, filesOf, useTicketUpload } from "./use-upload";
import { useActivity } from "./use-tickets";
import deActivity from "@/lib/i18n/de/activity";
import deDetail from "@/lib/i18n/de/detail";
import deList from "@/lib/i18n/de/list";
import dePriority from "@/lib/i18n/de/priority";
import deProject from "@/lib/i18n/de/project";
import dePeople from "@/lib/i18n/de/people";
import deTicket from "@/lib/i18n/de/ticket";
import deHierarchy from "@/lib/i18n/de/hierarchy";
import type { TicketType } from "@/lib/ticket-hierarchy";

const MESSAGES = { activity: deActivity, detail: deDetail, hierarchy: deHierarchy, list: deList, priority: dePriority, people: dePeople, project: deProject, ticket: deTicket };

type Props = {
  ticket: TicketRow;
  /** All tickets of the project: parent candidates and child tickets come from here. */
  tickets: TicketRow[];
  onOpen: (ticketId: string) => void;
  onCreateChild: (input: { title: string; type: TicketType }) => void;
  onPatch: (patch: TicketPatch) => void;
  onNavigate: (direction: 1 | -1) => void;
  onLabelCreated: (label: LabelRow) => void;
  /** Closes the task window ("…" → move or delete). Without it there is no "…" menu. */
  onClose?: () => void;
  /** Opens a task of this space by its key (e.g. a copy that is not in the list yet). */
  onOpenKey?: (key: string) => void;
  /** Big centered window: content left, comments/activity/files right (from lg on). */
  wide?: boolean;
  /**
   * Docked panel: the list next to it stays usable, so the ticket shortcuts only apply while the
   * focus is inside the ticket (otherwise "2" in the list would change this ticket's priority).
   */
  scopedShortcuts?: boolean;
};

function Counter({ value, max }: { value: number; max: number }) {
  return <span className={cn("text-xs tabular-nums", value > max * 0.9 ? "text-prio-high-ink" : "text-muted")}>{value}/{max}</span>;
}

/** Text field that saves on blur / Enter and when the panel closes (no explicit save button). */
function useDraft(initial: string, save: (value: string) => void) {
  const [draft, setDraft] = useState(initial);
  const latest = useRef({ draft, initial, save });
  useEffect(() => {
    latest.current = { draft, initial, save };
  });
  // Flush unsaved edits when switching tickets or closing the panel.
  useEffect(
    () => () => {
      const { draft: d, initial: i, save: s } = latest.current;
      if (d !== i) s(d);
    },
    [],
  );
  const commit = () => {
    if (draft !== initial) save(draft);
  };
  return { draft, setDraft, commit };
}

export function TicketDetail({ ticket, tickets, onOpen, onCreateChild, onPatch, onNavigate, onLabelCreated, onClose, onOpenKey, wide = false, scopedShortcuts = false }: Props) {
  const t = useT(MESSAGES);
  const { project, workspaceId, statuses, lists, spaceFolders, groups } = useProjectInfo();
  const key = `${project.key}-${ticket.number}`;
  const folderId = ticket.listId ? (lists.find((l) => l.id === ticket.listId)?.folderId ?? null) : null;
  const inTemplateFolder = Boolean(folderId && spaceFolders.find((f) => f.id === folderId)?.isTemplate);
  const today = todayInBerlin();
  const done = statuses.find((s) => s.id === ticket.statusId)?.category === "done";

  const title = useDraft(ticket.title, (v) => {
    const t = v.trim();
    if (t && t.length <= MAX_TITLE) onPatch({ title: t });
  });
  const parts = useParts(workspaceId, ticket.id);
  const actions = usePartActions(workspaceId, project.id, ticket.id);
  const [tab, setTab] = useState<"comments" | "activity" | "files">("comments");
  // Files dropped anywhere on the task (outside description and comment field, which take them
  // themselves) become files of the task; the "Dateien" tab opens to show them (feedback 2026-12-03).
  const uploader = useTicketUpload(ticket.id);
  const [dragOver, setDragOver] = useState(false);
  const locale = useLocale();
  const overdue = dueBucket(ticket.dueDate, today, done) === "overdue";
  const dueUrgent = Boolean(ticket.dueDate) && (overdue || (ticket.dueDate === today && !done));

  // Keyboard while the panel is open (not in fields or menus): ↑/↓ switch tickets,
  // 1–4 priority (Dringend … Niedrig), 0 none, A assign, D due date (KONZEPT §2.7).
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef({ onNavigate, onPatch, scopedShortcuts });
  useEffect(() => {
    latest.current = { onNavigate, onPatch, scopedShortcuts };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (latest.current.scopedShortcuts && !(e.target instanceof Element && e.target.closest("[data-ticket-panel]"))) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.closest("[role=menu],[role=listbox]"))) return;
      const key = e.key.toLowerCase();
      if (key === "arrowdown" || key === "arrowup") {
        e.preventDefault();
        latest.current.onNavigate(key === "arrowdown" ? 1 : -1);
      } else if (["0", "1", "2", "3", "4"].includes(key)) {
        e.preventDefault();
        latest.current.onPatch({ priority: key === "0" ? 0 : 5 - Number(key) });
      } else if (key === "a") {
        e.preventDefault();
        panel.current?.querySelector<HTMLButtonElement>("[data-assignee-picker] button[aria-haspopup]")?.click();
      } else if (key === "d") {
        e.preventDefault();
        const input = panel.current?.querySelector<HTMLInputElement>("input[data-due-input]");
        input?.focus();
        try {
          input?.showPicker();
        } catch {
          // showPicker needs a user gesture in some browsers – focus is enough then.
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const TABS = ["comments", "activity", "files"] as const;
  const tabLabel = (k: (typeof TABS)[number]) =>
    k === "comments"
      ? `${t.detail.comments}${parts.data?.comments.length ? ` · ${parts.data.comments.length}` : ""}`
      : k === "activity"
        ? t.detail.activity
        : `${t.detail.files} · ${parts.data?.attachments.length ?? ticket.attachmentCount}`;

  // Layout as in emuchat (Redesign X2): key and type, the title, the properties as a compact
  // list (label | value chip), description, hierarchy, checklist, then the tabs.
  const tabs = (
    <section aria-label={t.detail.tabs}>
      <div role="tablist" aria-label={t.detail.tabs} className="mb-3 flex gap-4 border-b border-border text-sm">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`tab-${k}`}
            aria-selected={tab === k}
            aria-controls={`panel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const next = TABS[(TABS.indexOf(k) + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
                setTab(next);
                document.getElementById(`tab-${next}`)?.focus();
              }
            }}
            className={cn("-mb-px border-b-2 px-1 pb-2", tab === k ? "border-accent font-semibold text-accent-strong" : "border-transparent text-secondary hover:text-text")}
          >
            {tabLabel(k)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "comments" ? (
          parts.data ? <Comments ticketId={ticket.id} comments={parts.data.comments} attachments={parts.data.attachments} actions={actions} /> : null
        ) : tab === "activity" ? (
          <Activity workspaceId={workspaceId} ticketId={ticket.id} />
        ) : parts.data ? (
          <Attachments workspaceId={workspaceId} ticketId={ticket.id} attachments={parts.data.attachments} manageAll={parts.data.manageAttachments} actions={actions} />
        ) : null}
      </div>
    </section>
  );

  return (
    // Wide window from lg on: both columns scroll on their own; the line between them can be dragged
    // (width per person, user_pref.ticket_side_width). Below lg everything stacks and the window scrolls.
    <div
      ref={panel}
      className={cn("relative", wide ? "flex flex-col gap-6 lg:h-full lg:flex-row lg:gap-0" : "flex flex-col gap-6")}
      onDragOver={(e) => {
        if (!dragsFiles(e.dataTransfer)) return;
        // Description, comment field and the files tab take files themselves (data-drop-zone).
        if (e.target instanceof Element && e.target.closest("[data-drop-zone]")) {
          setDragOver(false);
          return;
        }
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        if (!dragsFiles(e.dataTransfer)) return;
        e.preventDefault();
        const files = filesOf(e.dataTransfer);
        if (files.length === 0) return;
        setTab("files");
        void uploader.upload(files);
      }}
    >
      {dragOver ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-20 rounded-[var(--radius-card)] border-2 border-dashed border-accent bg-accent-soft/40">
          <span className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-surface px-3 py-1 text-sm font-medium text-accent-strong shadow-float">{t.detail.dropOnTask}</span>
        </div>
      ) : null}
      {uploader.busy ? <span className="sr-only" aria-live="polite">{t.detail.uploadingShort}</span> : null}
      <div className={cn("flex min-w-0 flex-col gap-6", wide && "lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-6")}>
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-sm text-muted">{key}</span>
            <TypeIcon type={ticket.type} withLabel className="text-xs" />
            <ParentLink ticket={ticket} tickets={tickets} onOpen={onOpen} />
            {onClose && onOpenKey ? (
              <span className="ml-auto">
                <TicketMenu ticket={ticket} ticketKey={key} onOpenKey={onOpenKey} onClose={onClose} />
              </span>
            ) : null}
          </div>
          {parts.data?.source ? <TicketSourceLine source={parts.data.source} /> : null}
          <label htmlFor="ticket-title" className="sr-only">{t.detail.title}</label>
          <textarea
            id="ticket-title"
            value={title.draft}
            maxLength={MAX_TITLE}
            rows={2}
            onChange={(e) => title.setDraft(e.target.value.replace(/\n/g, " "))}
            onBlur={title.commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                title.commit();
                e.currentTarget.blur();
              }
            }}
            className="-mx-1 field-sizing-content min-h-9 resize-none rounded-[var(--radius-field)] border border-transparent bg-transparent px-1 py-1 text-xl leading-snug font-bold hover:border-border focus:border-accent"
          />
          <div className="flex justify-end">
            <Counter value={title.draft.length} max={MAX_TITLE} />
          </div>
        </div>

        <DescriptionField ticketId={ticket.id} value={ticket.description ?? ""} onSave={(v) => onPatch({ description: v })} />

        <dl className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">{t.project.colStatus}</dt>
          <dd className="min-w-0"><StatusPicker value={ticket.statusId} ticketLabel={key} onChange={(statusId) => onPatch({ statusId })} /></dd>
          <ListField ticket={ticket} ticketKey={key} onPatch={onPatch} />
          <HierarchyFields ticket={ticket} tickets={tickets} onPatch={onPatch} />
          <dt className="text-muted">{t.list.colAssignee}</dt>
          <dd className="min-w-0"><AssigneePicker value={ticket.assigneeId} ticketLabel={key} onChange={(assigneeId) => onPatch({ assigneeId })} /></dd>
          <dt className="text-muted">{t.ticket.extraAssignees}</dt>
          <dd className="min-w-0">
            <ExtraAssignees value={ticket.extraAssigneeIds} mainAssignee={ticket.assigneeId} ticketLabel={key} onChange={(extraAssigneeIds) => onPatch({ extraAssigneeIds })} />
          </dd>
          {groups.length > 0 || ticket.groupIds.length > 0 ? (
            <>
              <dt className="text-muted">{t.people.groups}</dt>
              <dd className="min-w-0">
                <GroupAssignees value={ticket.groupIds} ticketLabel={key} onChange={(groupIds) => onPatch({ groupIds })} />
              </dd>
            </>
          ) : null}
          <dt className="text-muted">{t.people.responsible}</dt>
          <dd className="min-w-0">
            <Responsibles creator={ticket.createdBy} value={ticket.responsibleIds} ticketLabel={key} onChange={(responsibleIds) => onPatch({ responsibleIds })} />
          </dd>
          <dt className="text-muted">{t.project.colPriority}</dt>
          <dd className="min-w-0"><PriorityPicker value={ticket.priority} ticketLabel={key} onChange={(priority) => onPatch({ priority })} /></dd>
          <dt className="text-muted">{t.ticket.start}</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <Calendar size={14} className="ml-1.5 shrink-0 text-muted" />
            <input
              type="date"
              value={ticket.startDate ?? ""}
              max={ticket.dueDate ?? undefined}
              aria-label={t.ticket.startOf(key)}
              onChange={(e) => {
                const next = e.target.value || null;
                if (next !== ticket.startDate) onPatch({ startDate: next });
              }}
              className={cn("h-7 rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover", !ticket.startDate && "text-muted")}
            />
          </dd>
          <dt className="text-muted">{t.list.colDue}</dt>
          <dd className="flex min-w-0 items-center gap-1">
            <Calendar size={14} className={cn("ml-1.5 shrink-0", dueUrgent ? "text-prio-urgent-ink" : "text-muted")} />
            <input
              type="date"
              data-due-input
              value={ticket.dueDate ?? ""}
              min={ticket.startDate ?? undefined}
              aria-label={t.ticket.dueOf(key)}
              onChange={(e) => {
                const next = e.target.value || null;
                if (next !== ticket.dueDate) onPatch({ dueDate: next });
              }}
              className={cn("h-7 rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover", !ticket.dueDate && "text-muted", dueUrgent && "font-medium text-prio-urgent-ink")}
            />
            {/* Time of day (feedback 2026-11-27, Sprint 11d): only with a date; empty = all day. */}
            {ticket.dueDate ? (
              <input
                type="time"
                value={ticket.dueTime ?? ""}
                aria-label={t.ticket.dueTimeOf(key)}
                onChange={(e) => {
                  const next = e.target.value || null;
                  if (next !== ticket.dueTime) onPatch({ dueTime: next });
                }}
                className={cn("h-7 rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover", !ticket.dueTime && "text-muted")}
              />
            ) : null}
            {ticket.dueDate ? (
              <span className={cn("text-xs", dueUrgent ? "text-prio-urgent-ink" : "text-muted")}>
                {overdue ? <span className="sr-only">{t.list.due.overdue}: </span> : null}
                {relativeDue(ticket.dueDate, today, locale, t.list.dueRelative)}
              </span>
            ) : null}
          </dd>
          {/* Timing (ADR 022) only where it is used: template folders, key dates with followers, or to clear a set key date. */}
          {ticket.timingAnchorId || inTemplateFolder || tickets.some((x) => x.timingAnchorId === ticket.id) ? <TimingField ticket={ticket} tickets={tickets} ticketKey={key} onPatch={onPatch} /> : null}
          <dt className="self-start pt-2 text-muted">{t.detail.labels}</dt>
          <dd className="min-w-0">
            <LabelEditor
              workspaceId={workspaceId}
              ticket={ticket}
              onChange={(labelIds) => onPatch({ labelIds })}
              onCreated={onLabelCreated}
            />
          </dd>
          <CustomFieldRows ticket={ticket} ticketKey={key} onPatch={onPatch} />
        </dl>

        <ChildTickets ticket={ticket} tickets={tickets} onOpen={onOpen} onCreate={onCreateChild} />

        {parts.data ? (
          <Subtasks subtasks={parts.data.subtasks} actions={actions} canConvert={ticket.type === "story" || ticket.type === "task" || ticket.type === "milestone"} />
        ) : parts.isError ? (
          <p className="text-xs text-prio-urgent-ink">{t.detail.activityError}</p>
        ) : (
          <div className="h-24 animate-pulse rounded-[var(--radius-badge)] bg-hover" aria-hidden />
        )}

        {wide ? null : tabs}
        {/* Keyboard hints are pointless on touch screens. */}
        <p className="hidden text-xs text-muted [@media(hover:hover)]:block">{t.detail.navHint}</p>
      </div>
      {wide ? <SideColumn container={panel}>{tabs}</SideColumn> : null}
    </div>
  );
}

/** Right column of the wide window: own scrolling, width adjustable at its left edge (lg and up). */
function SideColumn({ container, children }: { container: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
  const t = useT(MESSAGES);
  const { ticketSideWidth, setTicketSideWidth } = usePrefs();
  const [drag, setDrag] = useState<number | null>(null);
  const total = () => container.current?.getBoundingClientRect().width ?? Number.POSITIVE_INFINITY;
  const width = drag ?? ticketSideWidth;
  return (
    <div style={{ "--side": `${width}px` } as React.CSSProperties} className="relative min-w-0 lg:min-h-0 lg:w-[var(--side)] lg:shrink-0 lg:border-l lg:border-border-subtle">
      <div className="max-lg:hidden">
        <ResizeHandle
          label={t.ticket.sideWidth}
          value={width}
          min={SIDE_MIN}
          max={SIDE_MAX}
          step={PANEL_STEP}
          edge="left"
          widthAt={(x) => clampSideWidth((container.current?.getBoundingClientRect().right ?? x) - x, total())}
          onDrag={setDrag}
          onCommit={(px) => setTicketSideWidth(clampSideWidth(px, total()))}
        />
      </div>
      <div className="lg:h-full lg:overflow-y-auto lg:pl-6">{children}</div>
    </div>
  );
}

const LABEL_COLORS = Object.values(PALETTE);

/** "Quelle: ClickUp" with a link to the task in the other tool (opens in a new tab). */
function TicketSourceLine({ source }: { source: TicketSource }) {
  const t = useT(MESSAGES);
  const name = PROVIDER_NAMES[source.provider];
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
      <span>{t.detail.source(name)}</span>
      {source.url ? (
        <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {t.detail.sourceOpen(name)}
          <OpenOut aria-hidden className="size-3" />
        </a>
      ) : null}
    </p>
  );
}

/** Tags of the task: chips, plus a picker with checkboxes (several at once), search and "anlegen". */
function LabelEditor({ workspaceId, ticket, onChange, onCreated }: { workspaceId: string; ticket: TicketRow; onChange: (ids: string[]) => void; onCreated: (l: LabelRow) => void }) {
  const t = useT(MESSAGES);
  const { labels } = useProjectInfo();
  const { slug } = useShell();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const current = labels.filter((l) => ticket.labelIds.includes(l.id));
  const q = value.trim().toLowerCase();
  const shown = labels.filter((l) => !q || l.name.toLowerCase().includes(q));
  const exact = labels.some((l) => l.name.toLowerCase() === q);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // Esc closes the picker, not the task window around it (native <dialog> "cancel").
    const dialog = box.current?.closest("dialog");
    const onCancel = (e: Event) => {
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    dialog?.addEventListener("cancel", onCancel);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      dialog?.removeEventListener("cancel", onCancel);
    };
  }, [open]);

  const toggle = (id: string, on: boolean) => onChange(on ? [...ticket.labelIds, id] : ticket.labelIds.filter((x) => x !== id));

  function create(name: string) {
    const n = name.trim();
    if (!n || pending) return;
    startTransition(async () => {
      const r = await createLabelAction({ workspaceId, name: n, color: LABEL_COLORS[labels.length % LABEL_COLORS.length]! });
      if (!r.ok) return toast({ message: r.error, tone: "error" });
      onCreated(r.data);
      onChange([...ticket.labelIds, r.data.id]);
      setValue("");
    });
  }

  return (
    <div ref={box} className="relative flex flex-wrap items-center gap-1.5 py-1">
      {current.map((l) => (
        <span key={l.id} className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs">
          <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: l.color }} />
          {l.name}
          <button
            type="button"
            onClick={() => toggle(l.id, false)}
            aria-label={t.detail.removeLabel(l.name)}
            className="rounded-full px-1 text-muted hover:bg-hover hover:text-text"
          >
            ×
          </button>
        </span>
      ))}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="h-7 rounded-[var(--radius-badge)] px-1.5 text-xs text-muted hover:bg-hover hover:text-text"
      >
        {t.detail.addLabelPlaceholder}
      </button>
      {open ? (
        <div
          role="group"
          aria-label={t.detail.addLabel}
          onKeyDown={(e) => {
            // Closes only the picker, not the task window (native <dialog> cancels on Escape).
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
          className="absolute top-full left-0 z-30 mt-1 flex w-64 flex-col gap-1 rounded-[var(--radius-card)] border border-border bg-surface p-2 shadow-float"
        >
          <input
            autoFocus
            value={value}
            aria-busy={pending}
            maxLength={50}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const hit = labels.find((l) => l.name.toLowerCase() === q);
              if (hit) toggle(hit.id, !ticket.labelIds.includes(hit.id));
              else create(value);
            }}
            aria-label={t.detail.searchLabels}
            placeholder={t.detail.searchLabels}
            className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2 text-[13px] placeholder:text-muted"
          />
          <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
            {labels.length === 0 ? <span className="px-1 text-xs text-muted">{t.detail.noLabels}</span> : null}
            {shown.map((l) => (
              <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-badge)] px-1 py-1 text-[13px] hover:bg-hover">
                <input type="checkbox" checked={ticket.labelIds.includes(l.id)} onChange={(e) => toggle(l.id, e.target.checked)} className="size-4 accent-[var(--accent)]" />
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: l.color }} />
                <span className="truncate">{l.name}</span>
              </label>
            ))}
          </div>
          {q && !exact ? (
            <button type="button" disabled={pending} onClick={() => create(value)} className="rounded-[var(--radius-badge)] px-1 py-1 text-left text-[13px] text-accent-strong hover:bg-hover">
              {t.detail.createLabel(value.trim())}
            </button>
          ) : null}
          <a href={`/${slug}/settings/tags`} className="border-t border-border-subtle px-1 pt-1.5 text-xs text-muted hover:text-text hover:underline">
            {t.detail.manageLabels}
          </a>
        </div>
      ) : null}
    </div>
  );
}

function Activity({ workspaceId, ticketId }: { workspaceId: string; ticketId: string }) {
  const t = useT(MESSAGES);
  const locale = useLocale();
  const { data, isError } = useActivity(workspaceId, ticketId);
  return (
    <section>
      {isError ? <p className="text-xs text-prio-urgent-ink">{t.detail.activityError}</p> : null}
      <ol className="flex flex-col gap-1.5 border-l border-border pl-3 text-xs">
        {(data ?? []).map((a) => (
          <li key={a.id}>
            <span className="font-medium">{a.actorName ?? t.activity.someone}</span> {describeTaskActivity(a, t, locale)}
            {a.via === "mcp" ? <span className="text-muted"> {t.activity.viaClaude}</span> : null}
            <span className="text-muted"> · <time dateTime={a.createdAt}>{relativeTime(a.createdAt, undefined, locale)}</time></span>
          </li>
        ))}
      </ol>
    </section>
  );
}
