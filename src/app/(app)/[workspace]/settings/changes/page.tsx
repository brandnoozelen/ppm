import type { Metadata } from "next";
import Link from "next/link";
import { changeActors, listChanges } from "@/db/queries/change-log";
import { listProjectsBasic } from "@/db/queries/projects";
import { describeChange } from "@/lib/activity-text";
import { hasRole, requireMember } from "@/lib/authz";
import { changeQueryString, readChangeQuery } from "@/lib/change-filter";
import { intlLocale } from "@/lib/i18n/locale";
import { getLocale, getT } from "@/lib/i18n/server";

// Change log (ADR 019): who changed what and when, for admins. Filters live in the query string
// (plain GET form, works without JavaScript); older entries page by keyset (?before=).

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t.changes.title };
}

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const field = "h-9 rounded-[var(--radius-badge)] border border-border bg-surface px-2 text-sm";

export default async function ChangesPage({ params, searchParams }: Props) {
  const t = await getT();
  const locale = await getLocale();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  if (!hasRole(ctx, "admin")) {
    return (
      <div className="mx-auto max-w-3xl p-4 md:p-6">
        <h1 className="text-xl font-semibold">{t.changes.title}</h1>
        <p className="mt-2 text-muted">{t.changes.noAccess}</p>
      </div>
    );
  }
  const query = readChangeQuery(await searchParams);
  const [{ rows, next }, spaces, people] = await Promise.all([listChanges(ctx.workspace.id, query), listProjectsBasic(ctx.workspace.id), changeActors(ctx.workspace.id)]);
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
  const time = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });
  const base = `/${slug}/settings/changes`;
  const filterOnly = { ...query, before: undefined };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">{t.changes.title}</h1>
        <p className="text-muted">{t.changes.intro}</p>
      </header>

      <form method="get" action={base} className="flex flex-wrap items-end gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-3">
        <label className="flex flex-col gap-1 text-[13px] font-medium">
          {t.changes.filterSpace}
          <select name="space" defaultValue={query.projectId ?? ""} className={field}>
            <option value="">{t.changes.allSpaces}</option>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium">
          {t.changes.filterPerson}
          <select name="person" defaultValue={query.actorId ?? ""} className={field}>
            <option value="">{t.changes.allPeople}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium">
          {t.changes.from}
          <input type="date" name="from" defaultValue={query.from} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium">
          {t.changes.to}
          <input type="date" name="to" defaultValue={query.to} className={field} />
        </label>
        <button type="submit" className="h-9 rounded-[var(--radius-badge)] bg-accent px-3.5 text-sm font-medium text-accent-contrast hover:bg-accent-hover">
          {t.changes.apply}
        </button>
        <Link href={base} className="h-9 content-center px-1 text-sm text-secondary underline-offset-2 hover:underline">
          {t.changes.reset}
        </Link>
        <a href={`/api/w/${ctx.workspace.id}/changes${changeQueryString(filterOnly)}`} className="ml-auto h-9 content-center text-sm text-accent-strong underline-offset-2 hover:underline">
          {t.changes.exportCsv}
        </a>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center text-muted">{t.changes.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <caption className="sr-only">{t.changes.title}</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted">
                <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">{t.changes.colTime}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t.changes.colPerson}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t.changes.colSpace}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t.changes.colWhat}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t.changes.colChange}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border-subtle align-top last:border-b-0">
                  <td className="px-3 py-2 whitespace-nowrap text-muted tabular-nums">
                    <time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.actorName ?? t.changes.someone}</td>
                  <td className="px-3 py-2">{row.projectId ? (spaceName.get(row.projectId) ?? "–") : "–"}</td>
                  <td className="px-3 py-2">
                    <span className="mr-1.5 rounded border border-border px-1 text-[11px] text-muted">{(t.changes.entities as Record<string, string>)[row.entity] ?? row.entity}</span>
                    {row.subject ?? ""}
                  </td>
                  <td className="px-3 py-2">
                    {describeChange(row, t, locale)}
                    {row.via === "mcp" ? <span className="ml-1 text-xs text-muted">({t.changes.viaClaude})</span> : row.via === "api" && row.entity === "task" ? <span className="ml-1 text-xs text-muted">({t.changes.viaApi})</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <nav className="flex gap-4 text-sm" aria-label={t.changes.title}>
        {query.before ? (
          <Link href={`${base}${changeQueryString(filterOnly)}`} className="text-accent-strong underline-offset-2 hover:underline">
            {t.changes.newest}
          </Link>
        ) : null}
        {next ? (
          <Link href={`${base}${changeQueryString(filterOnly, { before: `${next.at}~${next.id}` })}`} className="text-accent-strong underline-offset-2 hover:underline">
            {t.changes.older}
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
