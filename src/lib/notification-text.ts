import type { Messages } from "@/lib/i18n/de";
import deActivity from "@/lib/i18n/de/activity";
import deCommon from "@/lib/i18n/de/common";
import deNotifications from "@/lib/i18n/de/notifications";

// One wording for inbox and e-mail digest.
export type NotificationMessages = Pick<Messages, "activity" | "common" | "notifications">;
export type NotificationLine = {
  type: string;
  actor: string | null;
  key: string | null;
  title: string | null;
  payload: Record<string, unknown>;
  /** Today (YYYY-MM-DD, the person's time zone) when shown later, e.g. in the inbox. */
  today?: string;
};

export type DueWhen = { when: "today" | "tomorrow" | "past" | "later"; due: string };

/**
 * A "due tomorrow" reminder is written the day before; read later it must say what is true now
 * (feedback 2026-12-03): due today, tomorrow, or already past. Plain dates, so no time zone math.
 */
export function dueWhen(payload: Record<string, unknown>, today: string | undefined): DueWhen | null {
  const due = typeof payload.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.due) ? payload.due : null;
  if (!due || !today) return null;
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return { due, when: days < 0 ? "past" : days === 0 ? "today" : days === 1 ? "tomorrow" : "later" };
}

export function describeNotification(l: NotificationLine, t: NotificationMessages = { activity: deActivity, common: deCommon, notifications: deNotifications }): string {
  // Changes from a sync (feedback 2026-12-03) have no person, only the tool: "ClickUp hat …".
  const who = l.actor ?? (typeof l.payload.source === "string" ? l.payload.source : t.activity.someone);
  const what = l.key ? `${l.key} ${t.common.quote(l.title ?? "")}` : t.notifications.aTicket;
  switch (l.type) {
    case "assigned":
      return t.notifications.assigned(who, what);
    case "mention":
      return t.notifications.mention(who, what);
    case "reply":
      return t.notifications.reply(who, what);
    case "status":
      return t.notifications.status(who, what, String(l.payload.to ?? ""));
    case "start_today": {
      const start = typeof l.payload.start === "string" ? l.payload.start : "";
      return !l.today || start === l.today ? t.notifications.startToday(what) : t.notifications.startOn(what, start);
    }
    case "overdue":
      return t.notifications.duePast(what, typeof l.payload.due === "string" ? l.payload.due : "");
    case "due_changed":
      return t.notifications.dueChanged(who, what, typeof l.payload.due === "string" ? l.payload.due : null);
    case "field":
      return t.notifications.field(who, what, String(l.payload.field ?? ""), typeof l.payload.to === "string" && l.payload.to ? l.payload.to : null);
    case "due_tomorrow": {
      const d = dueWhen(l.payload, l.today);
      if (d?.when === "today") return t.notifications.dueToday(what);
      if (d?.when === "past") return t.notifications.duePast(what, d.due);
      return t.notifications.dueTomorrow(what);
    }
    default:
      return what;
  }
}
