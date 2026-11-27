import "server-only";
import { and, count, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { notification, project, ticket, user, userPref } from "@/db/schema";
import { DEFAULT_PREFS } from "@/db/queries/explorer";
import { isEmailMode, NOTIFICATION_TYPES, type EmailMode } from "@/lib/notification-prefs";

/** Not snoozed, or the reminder time has come (Sprint 11e). */
const due = () => or(isNull(notification.snoozedUntil), lte(notification.snoozedUntil, new Date()));

export type NotificationRow = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  readAt: string | null;
  actorName: string | null;
  ticketKey: string | null;
  ticketTitle: string | null;
  projectKey: string | null;
};

export async function listNotifications(workspaceId: string, userId: string, limit = 100): Promise<NotificationRow[]> {
  const rows = await db
    .select({
      id: notification.id,
      type: notification.type,
      payload: notification.payload,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
      actorName: user.name,
      number: ticket.number,
      ticketTitle: ticket.title,
      projectKey: project.key,
    })
    .from(notification)
    .leftJoin(user, eq(user.id, notification.actorId))
    .leftJoin(ticket, eq(ticket.id, notification.ticketId))
    .leftJoin(project, eq(project.id, ticket.projectId))
    .where(and(eq(notification.workspaceId, workspaceId), eq(notification.userId, userId), due()))
    // A reminder that has come back sorts by its reminder time.
    .orderBy(sql`${notification.readAt} is not null`, desc(sql`coalesce(${notification.snoozedUntil}, ${notification.createdAt})`))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    createdAt: r.createdAt.toISOString(),
    readAt: r.readAt ? r.readAt.toISOString() : null,
    actorName: r.actorName,
    ticketKey: r.projectKey && r.number ? `${r.projectKey}-${r.number}` : null,
    ticketTitle: r.ticketTitle,
    projectKey: r.projectKey,
  }));
}

export async function unreadCount(workspaceId: string, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notification)
    .where(and(eq(notification.workspaceId, workspaceId), eq(notification.userId, userId), isNull(notification.readAt), due()));
  return row?.n ?? 0;
}

/** Marks the given (or all) notifications of this user in this workspace as read. */
export async function markRead(workspaceId: string, userId: string, ids?: string[]) {
  await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notification.workspaceId, workspaceId),
        eq(notification.userId, userId),
        isNull(notification.readAt),
        ids ? inArray(notification.id, ids) : undefined,
      ),
    );
}

/** "Als ungelesen markieren" (Sprint 11e). */
export async function markUnread(workspaceId: string, userId: string, ids: string[]) {
  await db
    .update(notification)
    .set({ readAt: null })
    .where(and(eq(notification.workspaceId, workspaceId), eq(notification.userId, userId), inArray(notification.id, ids)));
}

/** "Später erinnern" (Sprint 11e): hidden until `until`, then back as unread. */
export async function snooze(workspaceId: string, userId: string, ids: string[], until: Date) {
  await db
    .update(notification)
    .set({ snoozedUntil: until, readAt: null })
    .where(and(eq(notification.workspaceId, workspaceId), eq(notification.userId, userId), inArray(notification.id, ids)));
}

export type NotificationPrefs = { email: EmailMode; desktop: boolean; quietStart: string | null; quietEnd: string | null; muted: string[] };
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { email: "daily", desktop: false, quietStart: null, quietEnd: null, muted: [] };

export async function getNotificationPrefs(workspaceId: string, userId: string): Promise<NotificationPrefs & { timezone: string }> {
  const [row] = await db
    .select({ email: userPref.emailNotifications, desktop: userPref.desktopNotifications, quietStart: userPref.quietStart, quietEnd: userPref.quietEnd, muted: userPref.mutedNotifications, timezone: user.timezone })
    .from(user)
    .leftJoin(userPref, and(eq(userPref.userId, user.id), eq(userPref.workspaceId, workspaceId)))
    .where(eq(user.id, userId))
    .limit(1);
  const timezone = row?.timezone ?? "Europe/Berlin";
  if (!row || row.email === null) return { ...DEFAULT_NOTIFICATION_PREFS, timezone };
  const muted = Array.isArray(row.muted) ? row.muted.filter((m) => (NOTIFICATION_TYPES as readonly string[]).includes(m)) : [];
  return { email: isEmailMode(row.email) ? row.email : "daily", desktop: Boolean(row.desktop), quietStart: row.quietStart, quietEnd: row.quietEnd, muted, timezone };
}

export async function setNotificationPrefs(workspaceId: string, userId: string, prefs: NotificationPrefs) {
  const set = { emailNotifications: prefs.email, desktopNotifications: prefs.desktop, quietStart: prefs.quietStart, quietEnd: prefs.quietEnd, mutedNotifications: prefs.muted };
  await db
    .insert(userPref)
    .values({ workspaceId, userId, ...DEFAULT_PREFS, ...set })
    .onConflictDoUpdate({ target: [userPref.userId, userPref.workspaceId], set });
}
