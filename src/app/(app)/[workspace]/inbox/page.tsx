import type { Metadata } from "next";
import { getNotificationPrefs, listInbox } from "@/db/queries/notifications";
import { requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { InboxList } from "./inbox-list";

export const metadata: Metadata = { title: "Inbox" };

type Props = { params: Promise<{ workspace: string }> };

export default async function InboxPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const [items, prefs] = await Promise.all([listInbox(ctx.workspace.id, ctx.user.id), getNotificationPrefs(ctx.workspace.id, ctx.user.id)]);
  const now = new Date();
  const unread = items.filter((n) => !n.readAt && !n.clearedAt && (!n.snoozedUntil || new Date(n.snoozedUntil) <= now)).length;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-2 p-4 md:p-6">
      <header className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-semibold">{t.inbox.title}</h1>
        <span className="text-[13px] text-muted">{t.inboxTools.unread(unread)}</span>
      </header>
      <InboxList workspaceId={ctx.workspace.id} slug={slug} items={items} now={now.toISOString()} timeZone={prefs.timezone} />
    </div>
  );
}
