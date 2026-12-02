import type { Metadata } from "next";
import { dueBucket, todayInBerlin, type DueBucket } from "@/components/tickets/list-model";
import { listAssignableMembers, listMyTasks } from "@/db/queries/tickets";
import { requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { MyTaskList } from "./my-task-list";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).me.title };
}

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<{ user?: string; project?: string }> };

const ORDER: DueBucket[] = ["overdue", "today", "week", "later", "none"];

export default async function MyTasksPage({ params, searchParams }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const { user: userParam, project: projectKey } = await searchParams;
  const ctx = await requireMember({ slug });
  // ?user= shows someone else's open tickets (from the dashboard); only members of this workspace.
  const members = userParam && userParam !== ctx.user.id ? await listAssignableMembers(ctx.workspace.id) : [];
  const other = members.find((m) => m.id === userParam) ?? null;
  const all = await listMyTasks(ctx.workspace.id, other?.id ?? ctx.user.id, ctx.user.id);
  const tasks = projectKey ? all.filter((t) => t.projectKey === projectKey) : all;
  const today = todayInBerlin();
  const groups = ORDER.map((bucket) => ({ bucket, tasks: tasks.filter((t) => dueBucket(t.dueDate, today) === bucket) })).filter((g) => g.tasks.length > 0);

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">{other ? t.me.titleOf(other.name) : t.me.title}</h1>
      <p className="mb-6 text-muted">{tasks.length === 0 ? (other ? t.me.emptyOther : t.me.empty) : t.me.count(tasks.length)}</p>
      <MyTaskList groups={groups.map((g) => ({ ...g, label: t.list.due[g.bucket] }))} slug={slug} workspaceId={ctx.workspace.id} />
    </div>
  );
}
