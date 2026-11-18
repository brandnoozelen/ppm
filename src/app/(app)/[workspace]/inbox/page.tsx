import type { Metadata } from "next";
import Link from "next/link";
import { listNotifications } from "@/db/queries/notifications";
import { requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { InboxList } from "./inbox-list";

export const metadata: Metadata = { title: "Inbox" };

type Props = { params: Promise<{ workspace: string }> };

export default async function InboxPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const items = await listNotifications(ctx.workspace.id, ctx.user.id);
  const unread = items.filter((n) => !n.readAt).length;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{t.inbox.title}</h1>
        <span className="text-[13px] text-muted">{t.inbox.unread(unread)}</span>
      </header>
      <InboxList workspaceId={ctx.workspace.id} slug={slug} items={items} />
      <p className="text-[13px] text-muted">
        {t.inbox.settingsHint}{" "}
        <Link href={`/${slug}/settings/preferences#notifications`} className="text-accent-strong underline underline-offset-2">{t.inbox.settingsLink}</Link>
      </p>
    </div>
  );
}
