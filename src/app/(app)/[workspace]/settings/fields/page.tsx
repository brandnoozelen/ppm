import type { Metadata } from "next";
import { listFieldsWithCounts, listSpaceOptions } from "@/db/queries/custom-fields";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { FieldEditor, FieldView, NewFieldForm } from "./field-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.fields.title };
}

type Props = { params: Promise<{ workspace: string }> };

/** Custom fields of the workspace (ADR 017): admins define them, members see which exist. */
export default async function FieldsPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const admin = hasRole(ctx, "admin");
  const [fields, spaces] = await Promise.all([listFieldsWithCounts(ctx.workspace.id), listSpaceOptions(ctx.workspace.id)]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">{t.fields.title}</h1>
        <p className="text-muted">{admin ? t.fields.intro : t.fields.introMember}</p>
      </header>
      {admin ? (
        <section aria-labelledby="new-field-heading" className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <h2 id="new-field-heading" className="font-semibold">{t.fields.newTitle}</h2>
          <NewFieldForm workspaceId={ctx.workspace.id} spaces={spaces} />
        </section>
      ) : null}
      {fields.length === 0 ? (
        <p className="text-muted">{t.fields.empty}</p>
      ) : (
        <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
          {fields.map((f) => (
            <li key={f.id} className="border-b border-border-subtle last:border-b-0">
              {admin ? <FieldEditor workspaceId={ctx.workspace.id} field={f} spaces={spaces} /> : <FieldView field={f} spaces={spaces} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
