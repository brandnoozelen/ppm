// Notification settings (ADR 015). Pure: shared by server jobs, actions and the settings page.

export const EMAIL_MODES = ["instant", "daily", "off"] as const;

/** Events a person can switch off one by one (Sprint 11e); the database drops muted ones on insert. */
export const NOTIFICATION_TYPES = ["assigned", "mention", "reply", "status", "due_tomorrow", "start_today", "overdue", "due_changed", "field"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export type EmailMode = (typeof EMAIL_MODES)[number];
export const isEmailMode = (v: unknown): v is EmailMode => typeof v === "string" && (EMAIL_MODES as readonly string[]).includes(v);

/** Minutes an unread notification waits before an "instant" mail – read in time, no mail. */
export const INSTANT_MAIL_DELAY_MIN = 2;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const isTime = (v: unknown): v is string => typeof v === "string" && TIME.test(v);
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes since midnight of `now` in `timeZone` (falls back to Europe/Berlin for unknown zones). */
export function localMinutes(now: Date, timeZone: string): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Inside the daily quiet time? Start = end means "never"; a window may wrap past midnight. */
export function isQuiet(now: Date, start: string | null, end: string | null, timeZone: string): boolean {
  if (!isTime(start) || !isTime(end) || start === end) return false;
  const m = localMinutes(now, timeZone);
  const s = minutes(start);
  const e = minutes(end);
  return s < e ? m >= s && m < e : m >= s || m < e;
}
