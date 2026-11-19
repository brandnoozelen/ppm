import { exportChanges } from "@/db/queries/change-log";
import { listProjectsBasic } from "@/db/queries/projects";
import { describeChange } from "@/lib/activity-text";
import { jsonError, requireApiMember } from "@/lib/api";
import { readChangeQuery } from "@/lib/change-filter";
import { toCsv } from "@/lib/csv";
import { getLocale, getT } from "@/lib/i18n/server";
import { todayInBerlin } from "@/components/tickets/list-model";

type Ctx = { params: Promise<{ workspaceId: string }> };

const TIME = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "medium" });

/** Change log as CSV for admins (ADR 019), same filters as the page. */
export async function GET(request: Request, { params }: Ctx) {
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  if (r.ctx.membership.role === "member") return jsonError(404, "not_found", "Nicht gefunden.");
  const [t, locale] = [await getT(), await getLocale()];
  const filter = readChangeQuery(new URL(request.url).searchParams);
  const [rows, spaces] = await Promise.all([exportChanges(r.ctx.workspace.id, { ...filter, before: undefined }), listProjectsBasic(r.ctx.workspace.id)]);
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
  const c = t.changes.csv;
  const body = toCsv(
    [c.time, c.person, c.space, c.entity, c.subject, c.change, c.via],
    rows.map((row) => [
      TIME.format(new Date(row.createdAt)),
      row.actorName ?? t.changes.someone,
      row.projectId ? (spaceName.get(row.projectId) ?? "") : "",
      (t.changes.entities as Record<string, string>)[row.entity] ?? row.entity,
      row.subject ?? "",
      describeChange(row, t, locale),
      row.via,
    ]),
  );
  console.info("change log export", { workspaceId: r.ctx.workspace.id, by: r.ctx.user.id, rows: rows.length });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aenderungsprotokoll-${r.ctx.workspace.slug}-${todayInBerlin()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
