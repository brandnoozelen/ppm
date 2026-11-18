import type { Metadata } from "next";
import { listLabelsWithCounts } from "@/db/queries/labels";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { LabelRowForm, LabelView, NewTagForm } from "./label-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.labels.title };
}

type Props = { params: Promise<{ workspace: string }> };

export default async function LabelsPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const admin = hasRole(ctx, "admin");
  const labels = await listLabelsWithCounts(ctx.workspace.id);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">{t.labels.title}</h1>
        <p className="text-muted">{admin ? t.labels.intro : t.labels.introMember}</p>
      </header>
      <section aria-labelledby="new-tag-heading" className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <h2 id="new-tag-heading" className="font-semibold">{t.labels.newTitle}</h2>
        <NewTagForm workspaceId={ctx.workspace.id} index={labels.length} />
      </section>
      {labels.length === 0 ? (
        <p className="text-muted">{t.labels.empty}</p>
      ) : (
        <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
          {labels.map((l) => (
            <li key={l.id} className="border-b border-border-subtle px-4 py-2 last:border-b-0">
              {admin ? <LabelRowForm workspaceId={ctx.workspace.id} label={l} /> : <LabelView label={l} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
