import type { Metadata } from "next";
import { listGroupsWithCounts } from "@/db/queries/groups";
import { listAssignableMembers } from "@/db/queries/tickets";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { GroupRowForm, GroupView, NewGroupForm } from "./group-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.groups.title };
}

type Props = { params: Promise<{ workspace: string }> };

/** Person groups (ADR 024): admins create and change them, members see who is in which group. */
export default async function GroupsPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const admin = hasRole(ctx, "admin");
  const [groups, members] = await Promise.all([listGroupsWithCounts(ctx.workspace.id), listAssignableMembers(ctx.workspace.id)]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">{t.groups.title}</h1>
        <p className="text-muted">{admin ? t.groups.intro : t.groups.introMember}</p>
      </header>
      {admin ? (
        <section aria-labelledby="new-group-heading" className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <h2 id="new-group-heading" className="font-semibold">{t.groups.newTitle}</h2>
          <NewGroupForm workspaceId={ctx.workspace.id} index={groups.length} members={members} />
        </section>
      ) : null}
      {groups.length === 0 ? (
        <p className="text-muted">{t.groups.empty}</p>
      ) : (
        <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
          {groups.map((g) => (
            <li key={g.id} className="border-b border-border-subtle px-4 py-2 last:border-b-0">
              {admin ? <GroupRowForm workspaceId={ctx.workspace.id} group={g} members={members} /> : <GroupView group={g} members={members} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
