import { contrast } from "@/lib/theme";
import { PALETTE, paletteColorFor } from "@/lib/palette";

// Daily summary mail like ClickUp's "Daily Summary" (feedback 2026-11-30): counts for today,
// tomorrow and overdue at the top, the tasks due today and the overdue ones with status label, path
// (Space › Ordner › Liste) and people, then the news of the last 24 hours. Pure: digest.ts queries,
// this builds subject, text and HTML (inline styles and tables – mail clients ignore <style>).

export const SUMMARY_SECTION_MAX = 10;

export type SummaryPerson = { id: string; name: string };
export type SummaryTask = {
  key: string;
  projectKey: string;
  title: string;
  /** Due day YYYY-MM-DD and optional time "HH:MM". */
  due: string;
  dueTime: string | null;
  status: { name: string; color: string };
  path: string[];
  people: SummaryPerson[];
};
export type DailySummary = {
  name: string;
  workspaceName: string;
  appUrl: string;
  slug: string;
  counts: { today: number; tomorrow: number; overdue: number };
  today: SummaryTask[];
  overdue: SummaryTask[];
  news: string[];
};

const BRAND = "#9a4a16";
const OVERDUE = "#c2410c";
const MUTED = "#78716c";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Black or white text on a status color, whichever reads better. */
export const textOn = (bg: string) => (/^#[0-9a-f]{6}$/i.test(bg) && contrast(bg, "#ffffff") >= 4.5 ? "#ffffff" : "#000000");

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

const dayLabel = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d}.${m}.`;
};

export const hasContent = (s: Pick<DailySummary, "counts" | "news">) => s.counts.today + s.counts.overdue > 0 || s.news.length > 0;

export function summarySubject(s: Pick<DailySummary, "workspaceName">) {
  return `Tageszusammenfassung | ${s.workspaceName}`;
}

const taskUrl = (s: DailySummary, t: SummaryTask) => `${s.appUrl}/${s.slug}/p/${encodeURIComponent(t.projectKey)}?t=${encodeURIComponent(t.key)}`;

export function summaryText(s: DailySummary): string {
  const line = (t: SummaryTask, overdue: boolean) =>
    `• [${t.status.name.toUpperCase()}] ${t.key} ${t.title}${overdue ? ` (fällig ${dayLabel(t.due)})` : t.dueTime ? ` (${t.dueTime})` : ""}\n  ${t.path.join(" > ")}`;
  const section = (title: string, tasks: SummaryTask[], total: number, overdue: boolean) =>
    total === 0 ? [] : [title, ...tasks.map((t) => line(t, overdue)), ...(total > tasks.length ? [`+ ${total - tasks.length} weitere`] : []), ""];
  return [
    `Hallo ${s.name},`,
    "",
    `Heute fällig: ${s.counts.today} · Morgen: ${s.counts.tomorrow} · Überfällig: ${s.counts.overdue}`,
    "",
    ...section("Heute fällig", s.today, s.counts.today, false),
    ...section("Überfällig", s.overdue, s.counts.overdue, true),
    ...(s.news.length ? ["Neuigkeiten", ...s.news.map((n) => `• ${n}`), ""] : []),
    `Meine Aufgaben: ${s.appUrl}/${s.slug}/me`,
    `Zur Inbox: ${s.appUrl}/${s.slug}/inbox`,
    "",
    "Wann und ob du E-Mails bekommst, stellst du unter Einstellungen → Benachrichtigungen ein.",
    `${s.appUrl}/${s.slug}/settings/preferences#notifications`,
  ].join("\n");
}

function avatars(people: SummaryPerson[]) {
  const shown = people.slice(0, 2);
  const rest = people.length - shown.length;
  const dot = (bg: string, fg: string, label: string, title: string) =>
    `<td style="padding:0 0 0 4px"><div title="${escape(title)}" style="width:26px;height:26px;line-height:26px;border-radius:13px;background:${bg};color:${fg};font-size:11px;font-weight:600;text-align:center">${escape(label)}</div></td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${shown
    .map((p) => {
      const bg = PALETTE[paletteColorFor(p.id)];
      return dot(bg, textOn(bg), initialsOf(p.name), p.name);
    })
    .join("")}${rest > 0 ? dot("#d6d3d1", "#1c1917", `+${rest}`, `${rest} weitere`) : ""}</tr></table>`;
}

function taskRow(s: DailySummary, t: SummaryTask, overdue: boolean, last: boolean) {
  const path = t.path.map((p, i) => (i === t.path.length - 1 ? `<b>${escape(p)}</b>` : escape(p))).join(" &gt; ");
  const when = overdue ? ` · fällig ${dayLabel(t.due)}` : t.dueTime ? ` · ${escape(t.dueTime)}` : "";
  return `<tr><td style="padding:14px 16px;${last ? "" : "border-bottom:1px solid #e7e5e4;"}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="vertical-align:top">
<div style="font-size:11px;color:${MUTED};line-height:1.4"><span style="display:inline-block;background:${escape(t.status.color)};color:${textOn(t.status.color)};font-size:10px;font-weight:700;letter-spacing:.02em;padding:2px 7px;border-radius:3px;margin-right:6px">${escape(t.status.name.toUpperCase())}</span>${path}${when}</div>
<a href="${escape(taskUrl(s, t))}" style="display:block;margin-top:6px;font-size:15px;line-height:1.35;color:#1c1917;text-decoration:none">${escape(t.title)}</a>
</td>
<td style="vertical-align:middle;width:1%;white-space:nowrap;padding-left:12px">${avatars(t.people)}</td>
</tr></table></td></tr>`;
}

function section(s: DailySummary, title: string, tasks: SummaryTask[], total: number, overdue: boolean) {
  if (total === 0) return "";
  const more = total > tasks.length ? `<p style="text-align:center;margin:10px 0 0;font-size:13px"><a href="${escape(`${s.appUrl}/${s.slug}/me`)}" style="color:${MUTED}">+ ${total - tasks.length} weitere</a></p>` : "";
  return `<h2 style="text-align:center;font-size:20px;font-weight:500;margin:28px 0 14px">${escape(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#fff;border:1px solid #e7e5e4;border-radius:6px;${overdue ? `border-left:3px solid ${OVERDUE};` : ""}">
${tasks.map((t, i) => taskRow(s, t, overdue, i === tasks.length - 1)).join("")}
</table>${more}`;
}

export function summaryHtml(s: DailySummary): string {
  const { today, tomorrow, overdue } = s.counts;
  const settings = `${s.appUrl}/${s.slug}/settings/preferences#notifications`;
  const news = s.news.length
    ? `<h2 style="text-align:center;font-size:20px;font-weight:500;margin:28px 0 14px">Neuigkeiten</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#fff;border:1px solid #e7e5e4;border-radius:6px"><tr><td style="padding:12px 16px">
<ul style="font-size:14px;line-height:1.6;margin:0;padding-left:18px">${s.news.map((n) => `<li>${escape(n)}</li>`).join("")}</ul>
<p style="margin:10px 0 0;font-size:13px"><a href="${escape(`${s.appUrl}/${s.slug}/inbox`)}" style="color:${BRAND}">Zur Inbox</a></p>
</td></tr></table>`
    : "";
  return `<!doctype html><html lang="de"><body style="margin:0;padding:24px 12px;background:#f5f5f4;font-family:Inter,Arial,sans-serif;color:#1c1917">
<div style="max-width:580px;margin:0 auto">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
<td style="font-size:24px;font-weight:700;color:${BRAND}">PPM</td>
<td style="text-align:right;font-size:13px;color:${MUTED}">Heute fällig: <b style="color:#1c1917">${today}</b> · Morgen: <b style="color:#1c1917">${tomorrow}</b> · Überfällig: <b style="color:${overdue > 0 ? OVERDUE : "#1c1917"}">${overdue}</b></td>
</tr></table>
<p style="font-size:14px;margin:20px 0 0">Hallo ${escape(s.name)},</p>
${section(s, "Heute fällig", s.today, today, false)}
${section(s, "Überfällig", s.overdue, overdue, true)}
${news}
<p style="text-align:center;margin:28px 0 0"><a href="${escape(`${s.appUrl}/${s.slug}/me`)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px">Meine Aufgaben öffnen</a></p>
<p style="text-align:center;font-size:12px;color:${MUTED};margin:20px 0 0"><a href="${escape(settings)}" style="color:${MUTED}">Wann und ob du E-Mails bekommst, stellst du unter Einstellungen → Benachrichtigungen ein.</a></p>
</div></body></html>`;
}
