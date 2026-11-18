import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { getNotificationPrefs } from "@/db/queries/notifications";
import { notification, project, ticket, user } from "@/db/schema";
import { json, requireApiMember } from "@/lib/api";
import { getT } from "@/lib/i18n/server";
import { isQuiet } from "@/lib/notification-prefs";
import { describeNotification } from "@/lib/notification-text";

type Ctx = { params: Promise<{ workspaceId: string }> };

/**
 * New unread notifications for the browser's desktop notifications (ADR 015): only when switched on
 * and outside the quiet time, at most 5, never older than 10 minutes. `after` is the cursor the
 * previous answer returned as `now`.
 */
export async function GET(request: Request, { params }: Ctx) {
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  const now = new Date();
  const prefs = await getNotificationPrefs(r.ctx.workspace.id, r.ctx.user.id);
  if (!prefs.desktop || isQuiet(now, prefs.quietStart, prefs.quietEnd, prefs.timezone)) return json({ now: now.toISOString(), items: [] });

  const raw = new URL(request.url).searchParams.get("after");
  const parsed = raw ? new Date(raw) : null;
  const floor = new Date(now.getTime() - 10 * 60_000);
  const after = parsed && !Number.isNaN(parsed.getTime()) && parsed > floor ? parsed : floor;
  const t = await getT();
  const rows = await db
    .select({ id: notification.id, type: notification.type, payload: notification.payload, actor: user.name, number: ticket.number, title: ticket.title, key: project.key })
    .from(notification)
    .leftJoin(user, eq(user.id, notification.actorId))
    .leftJoin(ticket, eq(ticket.id, notification.ticketId))
    .leftJoin(project, eq(project.id, ticket.projectId))
    .where(and(eq(notification.workspaceId, r.ctx.workspace.id), eq(notification.userId, r.ctx.user.id), isNull(notification.readAt), gt(notification.createdAt, after)))
    .orderBy(desc(notification.createdAt))
    .limit(5);
  const slug = r.ctx.workspace.slug;
  return json({
    now: now.toISOString(),
    items: rows.map((n) => {
      const key = n.key && n.number ? `${n.key}-${n.number}` : null;
      return {
        id: n.id,
        text: describeNotification({ type: n.type, actor: n.actor, key, title: n.title, payload: (n.payload ?? {}) as Record<string, unknown> }, t),
        url: key && n.key ? `/${slug}/p/${n.key}?t=${key}` : `/${slug}/inbox`,
      };
    }),
  });
}
