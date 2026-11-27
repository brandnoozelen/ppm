"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { NotificationRow } from "@/db/queries/notifications";
import { Button } from "@/components/ui/button";
import { Dropdown } from "@/components/ui/dropdown";
import { More } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { relativeTime } from "@/lib/relative-time";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/i18n/client";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/notification-prefs";
import { describeNotification, type NotificationMessages } from "@/lib/notification-text";
import { markNotificationsReadAction, markNotificationsUnreadAction, snoozeNotificationsAction } from "../actions";
import deActivity from "@/lib/i18n/de/activity";
import deCommon from "@/lib/i18n/de/common";
import deInbox from "@/lib/i18n/de/inbox";
import deInboxTools from "@/lib/i18n/de/inboxTools";
import deNotifications from "@/lib/i18n/de/notifications";

const MESSAGES = { activity: deActivity, common: deCommon, inbox: deInbox, inboxTools: deInboxTools, notifications: deNotifications };

const text = (n: NotificationRow, t: NotificationMessages) =>
  describeNotification({ type: n.type, actor: n.actorName, key: n.ticketKey, title: n.ticketTitle, payload: n.payload }, t);

/** Reminder times in the person's own time zone: in an hour, tomorrow 9:00, next Monday 9:00. */
function remindAt(kind: "hour" | "tomorrow" | "nextWeek", now = new Date()): Date {
  if (kind === "hour") return new Date(now.getTime() + 3600_000);
  const d = new Date(now);
  d.setHours(9, 0, 0, 0);
  if (kind === "tomorrow") d.setDate(d.getDate() + 1);
  else d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return d;
}

export function InboxList({ workspaceId, slug, items: initial }: { workspaceId: string; slug: string; items: NotificationRow[] }) {
  const t = useT(MESSAGES);
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [type, setType] = useState<NotificationType | "">("");
  const [, startTransition] = useTransition();
  const unread = items.filter((n) => !n.readAt);
  const shown = items.filter((n) => (!onlyUnread || !n.readAt) && (!type || n.type === type));

  const markRead = (ids?: string[]) => {
    const now = new Date().toISOString();
    setItems((all) => all.map((n) => (!ids || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)));
    startTransition(async () => {
      await markNotificationsReadAction({ workspaceId, ids });
      router.refresh();
    });
  };
  const markUnread = (id: string) => {
    setItems((all) => all.map((n) => (n.id === id ? { ...n, readAt: null } : n)));
    startTransition(async () => {
      await markNotificationsUnreadAction({ workspaceId, ids: [id] });
      router.refresh();
    });
  };
  const remind = (id: string, kind: "hour" | "tomorrow" | "nextWeek") => {
    setItems((all) => all.filter((n) => n.id !== id));
    startTransition(async () => {
      const r = await snoozeNotificationsAction({ workspaceId, ids: [id], until: remindAt(kind).toISOString() });
      toast(r.ok ? { message: t.inboxTools.snoozed, tone: "success" } : { message: r.error, tone: "error" });
      router.refresh();
    });
  };

  if (items.length === 0) return <p className="rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center text-muted">{t.inbox.empty}</p>;

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t.inboxTools.filters} className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          {t.inboxTools.onlyUnread}
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <span className="text-muted">{t.inboxTools.typeLabel}</span>
          <select value={type} onChange={(e) => setType(NOTIFICATION_TYPES.find((x) => x === e.target.value) ?? "")} className="h-8 rounded-[var(--radius-field)] border border-border bg-content px-2">
            <option value="">{t.inboxTools.allTypes}</option>
            {NOTIFICATION_TYPES.map((x) => (
              <option key={x} value={x}>{t.inboxTools.types[x]}</option>
            ))}
          </select>
        </label>
        {unread.length > 0 ? (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => markRead()}>{t.inbox.markAll}</Button>
        ) : null}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-border p-6 text-center text-[13px] text-muted">{t.inboxTools.noMatch}</p>
      ) : (
        <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
          {shown.map((n) => {
            const href = n.projectKey && n.ticketKey ? `/${slug}/p/${n.projectKey}?t=${n.ticketKey}` : `/${slug}`;
            const line = text(n, t);
            return (
              <li key={n.id} className="group flex items-start border-b border-border last:border-0 hover:bg-bg">
                <Link
                  href={href}
                  onClick={() => !n.readAt && markRead([n.id])}
                  className={cn("flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-[13px]", !n.readAt && "font-medium")}
                >
                  <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-accent")} />
                  <span className="min-w-0 flex-1">
                    {line}
                    {!n.readAt ? <span className="sr-only"> ({t.notifications.unreadSr})</span> : null}
                  </span>
                  {/* Relative time differs by a few seconds between server render and hydration – expected. */}
                  <time dateTime={n.createdAt} suppressHydrationWarning className="shrink-0 text-xs font-normal text-muted">{relativeTime(n.createdAt, undefined, locale)}</time>
                </Link>
                <div className="px-2 py-2">
                  <Dropdown
                    align="end"
                    trigger={<More />}
                    triggerLabel={t.inboxTools.actionsFor(line)}
                    triggerClassName="flex size-7 items-center justify-center rounded-[var(--radius-badge)] text-muted opacity-60 group-hover:opacity-100 hover:bg-hover hover:text-text focus-visible:opacity-100 aria-expanded:opacity-100"
                    items={[
                      n.readAt ? { label: t.inboxTools.markUnread, onSelect: () => markUnread(n.id) } : { label: t.inboxTools.markRead, onSelect: () => markRead([n.id]) },
                      { label: `${t.inboxTools.remindLater}: ${t.inboxTools.remind.hour}`, onSelect: () => remind(n.id, "hour") },
                      { label: `${t.inboxTools.remindLater}: ${t.inboxTools.remind.tomorrow}`, onSelect: () => remind(n.id, "tomorrow") },
                      { label: `${t.inboxTools.remindLater}: ${t.inboxTools.remind.nextWeek}`, onSelect: () => remind(n.id, "nextWeek") },
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
