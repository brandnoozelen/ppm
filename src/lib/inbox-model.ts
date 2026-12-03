// Inbox like ClickUp (feedback 2026-11-30): tabs Primär / Andere / Später / Gelöscht, one row per
// task (its newest notification), sections Heute / Gestern / Letzte 7 Tage / Älter. Pure, unit-tested.

export const INBOX_TABS = ["primary", "other", "later", "cleared"] as const;
export type InboxTab = (typeof INBOX_TABS)[number];
export const SECTIONS = ["today", "yesterday", "week", "older"] as const;
export type Section = (typeof SECTIONS)[number];

type Item = { id: string; type: string; ticketId: string | null; createdAt: string; readAt: string | null; snoozedUntil: string | null; clearedAt: string | null };

/** Status changes are "Andere"; what is addressed to the person (assignment, mention, reply, due) is "Primär". */
export function tabOf(n: Item, now: Date): InboxTab {
  if (n.clearedAt) return "cleared";
  if (n.snoozedUntil && new Date(n.snoozedUntil) > now) return "later";
  // Status and field changes are "Andere", like ClickUp (feedback 2026-11-30, 2026-12-03).
  return n.type === "status" || n.type === "field" ? "other" : "primary";
}

/** When a row counts: a reminder that has come back by its reminder time. */
export const shownAt = (n: Item) => n.snoozedUntil ?? n.createdAt;

export type InboxGroup<T extends Item> = { key: string; latest: T; items: T[]; unread: boolean };

/** One row per task (notifications without a task stay single), newest first. */
export function groupByTask<T extends Item>(items: T[]): InboxGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const n of items) {
    const key = n.ticketId ?? n.id;
    const list = groups.get(key);
    if (list) list.push(n);
    else groups.set(key, [n]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const sorted = [...list].sort((a, b) => shownAt(b).localeCompare(shownAt(a)));
      return { key, latest: sorted[0]!, items: sorted, unread: sorted.some((n) => !n.readAt) };
    })
    .sort((a, b) => shownAt(b.latest).localeCompare(shownAt(a.latest)));
}

/** The calendar day (YYYY-MM-DD) of an instant in a time zone; unknown zones count as Europe/Berlin. */
export function dayIn(d: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
}

/** Calendar days in the person's time zone – the same on the server and in the browser. */
export function sectionOf(iso: string, now: Date, timeZone: string): Section {
  const days = Math.round((Date.parse(dayIn(now, timeZone)) - Date.parse(dayIn(new Date(iso), timeZone))) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return "older";
}

/** Short excerpt of a comment: Markdown marks and mention syntax gone, one line. */
export function plainExcerpt(body: string, max = 160): string {
  const text = body
    .replace(/@\[([^\]]+)\]\([^)]*\)/g, "@$1")
    .replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, (_, label: string, url: string) => label || url)
    .replace(/(\*\*|__|\+\+|~~|`|\*)/g, "")
    .replace(/^#{1,3}\s+|^[-*]\s+|^\d+[.)]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
