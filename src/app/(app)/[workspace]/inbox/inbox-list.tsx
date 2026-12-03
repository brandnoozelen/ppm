"use client";

// Inbox like ClickUp (feedback 2026-11-30): tabs Primär / Andere / Später / Gelöscht, filter,
// settings and "Alles löschen" at the top, sections by day, one row per task with its status,
// who did it, what happened (comment excerpt) and when; on hover: read/unread, remind later, clear.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { InboxRow } from "@/db/queries/notifications";
import { statusTone } from "@/components/tickets/ticket-ui";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown } from "@/components/ui/dropdown";
import { Calendar, Check, Filter, Priority, Settings } from "@/components/ui/icons";
import { ReadIcon, RemindIcon, RestoreIcon, TabClearedIcon, TabLaterIcon, TabOtherIcon, TabPrimaryIcon, UnreadIcon } from "@/components/ui/inbox-icons";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/i18n/client";
import { intlLocale } from "@/lib/i18n/locale";
import { dayIn, groupByTask, INBOX_TABS, plainExcerpt, sectionOf, SECTIONS, shownAt, tabOf, type InboxGroup, type InboxTab } from "@/lib/inbox-model";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/notification-prefs";
import { describeNotification, dueWhen, type NotificationMessages } from "@/lib/notification-text";
import { clearNotificationsAction, markNotificationsReadAction, markNotificationsUnreadAction, snoozeNotificationsAction } from "../actions";
import deActivity from "@/lib/i18n/de/activity";
import deCommon from "@/lib/i18n/de/common";
import deInbox from "@/lib/i18n/de/inbox";
import deInboxTools from "@/lib/i18n/de/inboxTools";
import deNotifications from "@/lib/i18n/de/notifications";

const MESSAGES = { activity: deActivity, common: deCommon, inbox: deInbox, inboxTools: deInboxTools, notifications: deNotifications };
type T = NotificationMessages & { inbox: typeof deInbox; inboxTools: typeof deInboxTools };

const TAB_ICON = { primary: TabPrimaryIcon, other: TabOtherIcon, later: TabLaterIcon, cleared: TabClearedIcon } as const;
const PRIORITY_TONE = ["", "text-prio-low-ink", "text-prio-medium-ink", "text-prio-high-ink", "text-prio-urgent-ink"] as const;

/** The full sentence: link name for screen readers (and the e-mail wording). */
const sentence = (n: InboxRow, t: NotificationMessages, today: string) =>
  describeNotification({ type: n.type, actor: n.actorName, key: n.ticketKey, title: n.ticketTitle, payload: n.payload, today }, t);

/** What happened, without the task (the title stands left of it): the comment itself where there is one. */
function what(n: InboxRow, t: T, today: string): string {
  const who = n.actorName ?? (typeof n.payload.source === "string" ? n.payload.source : t.activity.someone);
  if ((n.type === "mention" || n.type === "reply") && n.excerpt) return plainExcerpt(n.excerpt);
  switch (n.type) {
    case "assigned":
      return t.inboxTools.short.assigned(who);
    case "mention":
      return t.inboxTools.short.mention(who);
    case "reply":
      return t.inboxTools.short.reply(who);
    case "status":
      return t.inboxTools.short.status(who, String(n.payload.to ?? ""));
    case "start_today": {
      const start = typeof n.payload.start === "string" ? n.payload.start : "";
      return start === today ? t.inboxTools.short.startToday : t.inboxTools.short.startOn(start);
    }
    case "overdue":
      return t.inboxTools.short.duePast(typeof n.payload.due === "string" ? n.payload.due : "");
    case "due_changed":
      return t.inboxTools.short.dueChanged(who, typeof n.payload.due === "string" ? n.payload.due : null);
    case "field":
      return t.inboxTools.short.field(who, String(n.payload.field ?? ""), typeof n.payload.to === "string" && n.payload.to ? n.payload.to : null);
    case "due_tomorrow": {
      const d = dueWhen(n.payload, today);
      return d?.when === "today" ? t.inboxTools.short.dueToday : d?.when === "past" ? t.inboxTools.short.duePast(d.due) : t.inboxTools.short.dueTomorrow;
    }
    default:
      return sentence(n, t, today);
  }
}

/** Reminder times in the person's own time zone: in an hour, tomorrow 9:00, next Monday 9:00. */
function remindAt(kind: "hour" | "tomorrow" | "nextWeek", now = new Date()): Date {
  if (kind === "hour") return new Date(now.getTime() + 3600_000);
  const d = new Date(now);
  d.setHours(9, 0, 0, 0);
  if (kind === "tomorrow") d.setDate(d.getDate() + 1);
  else d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return d;
}

type Props = { workspaceId: string; slug: string; items: InboxRow[]; now: string; timeZone: string };

export function InboxList({ workspaceId, slug, items: initial, now: nowIso, timeZone }: Props) {
  const t = useT(MESSAGES) as T;
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [tab, setTab] = useState<InboxTab>("primary");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [type, setType] = useState<NotificationType | "">("");
  const [, startTransition] = useTransition();
  const now = useMemo(() => new Date(nowIso), [nowIso]);

  const byTab = useMemo(() => {
    const out: Record<InboxTab, InboxRow[]> = { primary: [], other: [], later: [], cleared: [] };
    for (const n of items) out[tabOf(n, now)].push(n);
    return out;
  }, [items, now]);
  const groups = groupByTask(byTab[tab].filter((n) => !type || n.type === type)).filter((g) => !onlyUnread || g.unread);
  const filtered = onlyUnread || type !== "";

  const fmtTime = new Intl.DateTimeFormat(intlLocale(locale), { timeZone, hour: "2-digit", minute: "2-digit" });
  const fmtDay = new Intl.DateTimeFormat(intlLocale(locale), { timeZone, day: "numeric", month: "short" });
  const fmtWhen = new Intl.DateTimeFormat(intlLocale(locale), { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const today = dayIn(now, timeZone);
  const when = (iso: string) => (dayIn(new Date(iso), timeZone) === today ? fmtTime.format(new Date(iso)) : fmtDay.format(new Date(iso)));

  const patch = (ids: string[], change: Partial<InboxRow>) => setItems((all) => all.map((n) => (ids.includes(n.id) ? { ...n, ...change } : n)));
  const done = (r: { ok: boolean; error?: string }) => {
    if (!r.ok) toast({ message: r.error ?? "", tone: "error" });
    router.refresh();
  };

  const markRead = (ids: string[]) => {
    const at = new Date().toISOString();
    setItems((all) => all.map((n) => (ids.includes(n.id) && !n.readAt ? { ...n, readAt: at } : n)));
    startTransition(async () => done(await markNotificationsReadAction({ workspaceId, ids })));
  };
  const markUnread = (ids: string[]) => {
    patch(ids, { readAt: null });
    startTransition(async () => done(await markNotificationsUnreadAction({ workspaceId, ids })));
  };
  const remind = (ids: string[], kind: "hour" | "tomorrow" | "nextWeek") => {
    const until = remindAt(kind).toISOString();
    patch(ids, { snoozedUntil: until, readAt: null, clearedAt: null });
    startTransition(async () => {
      const r = await snoozeNotificationsAction({ workspaceId, ids, until });
      if (r.ok) toast({ message: t.inboxTools.snoozed, tone: "success" });
      done(r);
    });
  };
  const clear = (ids: string[]) => {
    const before = items;
    const at = new Date().toISOString();
    setItems((all) => all.map((n) => (ids.includes(n.id) ? { ...n, clearedAt: at, readAt: n.readAt ?? at } : n)));
    startTransition(async () => {
      const r = await clearNotificationsAction({ workspaceId, ids });
      if (r.ok) {
        toast({
          message: t.inboxTools.cleared(groupCount(before, ids)),
          tone: "success",
          action: {
            label: t.inboxTools.undo,
            onClick: () => {
              setItems((all) => all.map((n) => (ids.includes(n.id) ? { ...n, clearedAt: null } : n)));
              startTransition(async () => done(await clearNotificationsAction({ workspaceId, ids, restore: true })));
            },
          },
        });
      }
      done(r);
    });
  };
  const restore = (ids: string[]) => {
    patch(ids, { clearedAt: null });
    startTransition(async () => done(await clearNotificationsAction({ workspaceId, ids, restore: true })));
  };

  const sections = SECTIONS.map((s) => ({ s, rows: groups.filter((g) => sectionOf(shownAt(g.latest), now, timeZone) === s) })).filter((x) => x.rows.length > 0);
  const clearable = tab === "primary" || tab === "other" ? groups.flatMap((g) => g.items.map((n) => n.id)) : [];

  return (
    <div className="flex flex-col">
      <div role="tablist" aria-label={t.inboxTools.tabsLabel} className="grid grid-cols-4 border-b border-border">
        {INBOX_TABS.map((x) => {
          const Icon = TAB_ICON[x];
          const unread = x === "primary" || x === "other" ? groupByTask(byTab[x]).filter((g) => g.unread).length : 0;
          return (
            <button
              key={x}
              type="button"
              role="tab"
              id={`inbox-tab-${x}`}
              aria-selected={tab === x}
              aria-controls="inbox-panel"
              tabIndex={tab === x ? 0 : -1}
              onClick={() => setTab(x)}
              onKeyDown={(e) => {
                const i = INBOX_TABS.indexOf(x);
                const next = e.key === "ArrowRight" ? INBOX_TABS[(i + 1) % 4] : e.key === "ArrowLeft" ? INBOX_TABS[(i + 3) % 4] : null;
                if (!next) return;
                e.preventDefault();
                setTab(next);
                document.getElementById(`inbox-tab-${next}`)?.focus();
              }}
              className={cn(
                "-mb-px flex items-center justify-center gap-2 border-b-2 px-2 py-3 text-[13px] font-medium md:justify-start md:px-4 md:text-sm",
                tab === x ? "border-text text-text" : "border-transparent text-muted hover:text-text",
              )}
            >
              <Icon size={16} />
              <span className="truncate">{t.inboxTools.tabs[x]}</span>
              {unread > 0 ? <span className="rounded-full bg-accent px-1.5 text-[11px] leading-4 font-semibold text-accent-contrast">{unread}</span> : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 py-3">
        <details className="relative">
          <summary className={cn("flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-full border px-3 text-[13px] [&::-webkit-details-marker]:hidden", filtered ? "border-accent text-accent-strong" : "border-border text-muted hover:text-text")}>
            <Filter size={14} />
            {t.inboxTools.filters}
          </summary>
          <div role="group" aria-label={t.inboxTools.filters} className="absolute top-full left-0 z-20 mt-1 flex w-64 flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-3 shadow-lg">
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} className="size-4 accent-[var(--accent)]" />
              {t.inboxTools.onlyUnread}
            </label>
            <label className="flex flex-col gap-1 text-[13px]">
              <span className="text-muted">{t.inboxTools.typeLabel}</span>
              <select value={type} onChange={(e) => setType(NOTIFICATION_TYPES.find((x) => x === e.target.value) ?? "")} className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2">
                <option value="">{t.inboxTools.allTypes}</option>
                {NOTIFICATION_TYPES.map((x) => (
                  <option key={x} value={x}>{t.inboxTools.types[x]}</option>
                ))}
              </select>
            </label>
          </div>
        </details>
        <div className="ml-auto flex items-center gap-2">
          <Link
            href={`/${slug}/settings/preferences#notifications`}
            aria-label={t.inboxTools.settings}
            title={t.inboxTools.settings}
            className="flex size-8 items-center justify-center rounded-[var(--radius-field)] border border-border text-muted hover:bg-hover hover:text-text"
          >
            <Settings size={16} />
          </Link>
          {clearable.length > 0 ? (
            <button type="button" onClick={() => clear(clearable)} className="flex h-8 items-center gap-1.5 rounded-[var(--radius-field)] border border-border px-3 text-[13px] hover:bg-hover">
              <TabClearedIcon size={14} />
              {t.inboxTools.clearAll}
            </button>
          ) : null}
        </div>
      </div>

      <div id="inbox-panel" role="tabpanel" aria-labelledby={`inbox-tab-${tab}`} className="flex flex-col gap-5">
        {groups.length === 0 ? (
          <p className="rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center text-[13px] text-muted">
            {filtered ? t.inboxTools.noMatch : items.length === 0 && tab === "primary" ? t.inboxTools.empty : t.inboxTools.emptyTab[tab]}
          </p>
        ) : (
          sections.map(({ s, rows }) => (
            <section key={s} aria-labelledby={`inbox-sec-${s}`}>
              <h2 id={`inbox-sec-${s}`} className="mb-2 px-1 text-[15px] font-semibold">{t.inboxTools.sections[s]}</h2>
              <ul className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
                {rows.map((g) => (
                  <Row key={g.key} g={g} t={t} today={today} slug={slug} tab={tab} when={when} remindLabel={(iso) => t.inboxTools.remindsAt(fmtWhen.format(new Date(iso)))} onOpen={markRead} onUnread={markUnread} onRemind={remind} onClear={clear} onRestore={restore} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

/** How many rows (tasks) the cleared ids were – for the toast. */
function groupCount(items: InboxRow[], ids: string[]): number {
  return groupByTask(items.filter((n) => ids.includes(n.id))).length;
}

type RowProps = {
  g: InboxGroup<InboxRow>;
  t: T;
  /** Today in the person's time zone, for "due today/tomorrow/on …". */
  today: string;
  slug: string;
  tab: InboxTab;
  when: (iso: string) => string;
  remindLabel: (iso: string) => string;
  onOpen: (ids: string[]) => void;
  onUnread: (ids: string[]) => void;
  onRemind: (ids: string[], kind: "hour" | "tomorrow" | "nextWeek") => void;
  onClear: (ids: string[]) => void;
  onRestore: (ids: string[]) => void;
};

function Row({ g, t, today, slug, tab, when, remindLabel, onOpen, onUnread, onRemind, onClear, onRestore }: RowProps) {
  const n = g.latest;
  const ids = g.items.map((x) => x.id);
  const href = n.projectKey && n.ticketKey ? `/${slug}/p/${n.projectKey}?t=${n.ticketKey}` : `/${slug}`;
  const full = sentence(n, t, today);
  const label = (n.type === "mention" || n.type === "reply") && n.excerpt ? `${full}: ${plainExcerpt(n.excerpt)}` : full;
  const iconBtn = "flex size-8 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:bg-hover hover:text-text";
  const done = n.status?.category === "done";

  return (
    <li className="group relative flex items-center border-b border-border last:border-0 hover:bg-bg focus-within:bg-bg">
      <Link
        href={href}
        aria-label={g.unread ? `${label} (${t.notifications.unreadSr})` : label}
        onClick={() => g.unread && onOpen(ids)}
        className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 py-3 pr-2 pl-4 text-[13px] md:grid-cols-[auto_minmax(0,16rem)_minmax(0,1fr)_auto] md:text-sm"
      >
        {n.status ? (
          <span aria-hidden title={n.status.name} className={cn("flex size-4 shrink-0 items-center justify-center rounded-full", statusTone(n.status))}>
            {done ? <Check size={11} strokeWidth={3} /> : null}
          </span>
        ) : (
          <span aria-hidden className="size-4 shrink-0 rounded-full border border-dashed border-muted" />
        )}
        <span className={cn("min-w-0 truncate", g.unread ? "font-semibold" : "font-normal")}>
          {n.ticketTitle ?? full}
        </span>
        <span className="col-start-2 flex min-w-0 items-center gap-2 text-muted md:col-start-3">
          {n.actorId && n.actorName ? (
            <Avatar user={{ id: n.actorId, name: n.actorName, image: n.actorImage }} size="sm" />
          ) : (
            <Calendar size={16} className="shrink-0" />
          )}
          <span className="min-w-0 truncate">{what(n, t, today)}</span>
          {g.items.length > 1 ? <span className="shrink-0 rounded-full bg-hover px-1.5 text-[11px]">{t.inboxTools.more(g.items.length - 1)}</span> : null}
        </span>
        <span className="hidden items-center gap-3 md:flex md:group-focus-within:opacity-0 md:group-hover:opacity-0">
          {n.priority >= 3 ? <Priority size={14} className={PRIORITY_TONE[n.priority]} /> : null}
          {tab === "later" && n.snoozedUntil ? (
            <span className="text-xs text-muted">{remindLabel(n.snoozedUntil)}</span>
          ) : (
            <time dateTime={shownAt(n)} className="text-xs text-muted">{when(shownAt(n))}</time>
          )}
          {g.unread ? <span aria-hidden className="size-2 rounded-full bg-accent" /> : <span aria-hidden className="size-2" />}
        </span>
      </Link>
      {/* Actions: always on phones, on hover or keyboard focus on larger screens (over the date). */}
      <div className="flex shrink-0 items-center gap-1 pr-3 md:absolute md:top-1/2 md:right-0 md:-translate-y-1/2 md:bg-bg md:pl-2 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
        {g.unread ? (
          <button type="button" aria-label={t.inboxTools.markReadFor(full)} title={t.inboxTools.markRead} onClick={() => onOpen(ids)} className={iconBtn}>
            <ReadIcon size={16} />
          </button>
        ) : (
          <button type="button" aria-label={t.inboxTools.markUnreadFor(full)} title={t.inboxTools.markUnread} onClick={() => onUnread([n.id])} className={iconBtn}>
            <UnreadIcon size={16} />
          </button>
        )}
        {tab !== "cleared" ? (
          <Dropdown
            align="end"
            trigger={<RemindIcon size={16} />}
            triggerLabel={t.inboxTools.remindFor(full)}
            triggerClassName={iconBtn}
            items={[
              { label: t.inboxTools.remind.hour, onSelect: () => onRemind(ids, "hour") },
              { label: t.inboxTools.remind.tomorrow, onSelect: () => onRemind(ids, "tomorrow") },
              { label: t.inboxTools.remind.nextWeek, onSelect: () => onRemind(ids, "nextWeek") },
            ]}
          />
        ) : null}
        {tab === "cleared" ? (
          <button type="button" aria-label={t.inboxTools.restoreFor(full)} onClick={() => onRestore(ids)} className="ml-1 flex h-8 items-center gap-1.5 rounded-[var(--radius-field)] border border-border px-3 text-[13px] hover:bg-hover">
            <RestoreIcon size={14} />
            <span className="hidden md:inline">{t.inboxTools.restore}</span>
          </button>
        ) : (
          <button type="button" aria-label={t.inboxTools.clearFor(full)} onClick={() => onClear(ids)} className="ml-1 flex h-8 items-center gap-1.5 rounded-[var(--radius-field)] bg-accent px-3 text-[13px] font-medium text-accent-contrast hover:bg-accent-hover">
            <Check size={14} />
            <span className="hidden md:inline">{t.inboxTools.clear}</span>
          </button>
        )}
      </div>
    </li>
  );
}
