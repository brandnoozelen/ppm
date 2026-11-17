import type { Metadata } from "next";
import { listLabelsWithCounts } from "@/db/queries/labels";
import { requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { LabelRowForm } from "./label-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.labels.title };
}

type Props = { params: Promise<{ workspace: string }> };

export default async function LabelsPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireRole({ slug }, "admin");
  const labels = await listLabelsWithCounts(ctx.workspace.id);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">{t.labels.title}</h1>
        <p className="text-muted">{t.labels.intro}</p>
      </header>
      {labels.length === 0 ? (
        <p className="text-muted">{t.labels.empty}</p>
      ) : (
        <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
          {labels.map((l) => (
            <li key={l.id} className="border-b border-border-subtle px-4 py-2 last:border-b-0">
              <LabelRowForm workspaceId={ctx.workspace.id} label={l} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
