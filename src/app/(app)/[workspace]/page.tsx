import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { listArchivedProjects, listProjectsWithTickets } from "@/db/queries/projects";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { MAX_TEMPLATE_TICKETS } from "@/lib/onboarding/templates";
import { setProjectArchivedAction } from "./actions";

type Props = { params: Promise<{ workspace: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { workspace } = await params;
  const ctx = await requireMember({ slug: workspace });
  return { title: ctx.workspace.name };
}

// A workspace still holding at most the onboarding project counts as new: admins get the import offer.
const EXAMPLE_TICKETS = MAX_TEMPLATE_TICKETS;

// Placeholder overview until lists and boards arrive (Sprints 2–4).
export default async function WorkspacePage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const isAdmin = hasRole(ctx, "admin");
  const [projects, archived] = await Promise.all([
    listProjectsWithTickets(ctx.workspace.id),
    isAdmin ? listArchivedProjects(ctx.workspace.id) : Promise.resolve([]),
  ]);
  const isNew = isAdmin && projects.length <= 1 && projects.every((p) => p.tickets.length <= EXAMPLE_TICKETS);

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="mb-6 text-xl font-semibold">{t.workspace.welcome(ctx.workspace.name)}</h1>
      {isNew ? (
        <section aria-labelledby="import-heading" className="mb-6 rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <h2 id="import-heading" className="font-semibold">{t.workspace.importTitle}</h2>
          <p className="mt-1 text-[13px] text-muted">{t.workspace.importText}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link
              href={`/${slug}/settings/data/import`}
              className="inline-flex h-9 items-center rounded-[var(--radius-badge)] bg-accent px-3.5 text-sm font-medium text-accent-contrast hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t.workspace.importButton}
            </Link>
            <Link href="/umziehen" className="text-[13px] text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              {t.workspace.importHelp}
            </Link>
          </div>
        </section>
      ) : null}
      {projects.map((p) => (
        <section key={p.id} className="mb-6 rounded-[var(--radius-card)] border border-border bg-surface">
          <h2 className="border-b border-border font-semibold">
            <Link href={`/${slug}/p/${p.key}`} className="flex items-center gap-2 px-4 py-2 hover:bg-hover">
              <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: p.color }} />
              {p.icon ? <span aria-hidden>{p.icon}</span> : null}
              {p.name}
            </Link>
          </h2>
          <ul>
            {p.tickets.map((t) => (
              <li key={t.id} className="border-b border-border last:border-0">
                {/* Opens the ticket in its project (the same big window or side panel as there). */}
                <Link href={`/${slug}/p/${p.key}?t=${p.key}-${t.number}`} className="flex gap-3 px-4 py-2 hover:bg-hover">
                  <span className="font-mono text-[13px] text-muted">
                    {p.key}-{t.number}
                  </span>
                  {t.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {archived.length > 0 ? (
        <section aria-labelledby="archived-heading" className="mt-10">
          <h2 id="archived-heading" className="mb-2 font-semibold">{t.workspace.archived}</h2>
          <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
            {archived.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-b border-border px-4 py-2 last:border-0">
                <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                <span className="flex-1">{p.name}</span>
                <span className="font-mono text-[13px] text-muted">{p.key}</span>
                <form action={setProjectArchivedAction}>
                  <input type="hidden" name="workspaceId" value={ctx.workspace.id} />
                  <input type="hidden" name="projectId" value={p.id} />
                  <input type="hidden" name="archived" value="false" />
                  <Button type="submit" size="sm" aria-label={t.workspace.restoreLabel(p.name)}>{t.workspace.restore}</Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
