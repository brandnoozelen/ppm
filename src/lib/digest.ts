import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { describeNotification } from "@/lib/notification-text";
import { INSTANT_MAIL_DELAY_MIN, isQuiet } from "@/lib/notification-prefs";
import { SUMMARY_SECTION_MAX, hasContent, summaryHtml, summarySubject, summaryText, type DailySummary, type SummaryTask } from "@/lib/daily-summary";

// Daily e-mail digest (KONZEPT §2.8): one mail per person and workspace in the layout of ClickUp's
// Daily Summary (src/lib/daily-summary.ts) – tasks due today and overdue, then what happened in the
// last 24 hours; plus "due tomorrow" reminders. No per-event mail flood. People who chose "instant"
// get runInstantMails() instead (ADR 015). Idempotent per day:
// each recipient is claimed atomically (last_digest_on = today) before the mail goes out.

const DIGEST_HOUR = 7; // Europe/Berlin

function berlin(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type Recipient = { name: string; email: string; ws_name: string; ws_slug: string };

/** One mail with a list of news (daily digest and "instant" mails share it). */
function notificationMail(c: Recipient, items: string[]) {
  const url = `${env.APP_URL}/${c.ws_slug}/inbox`;
  const settings = `${env.APP_URL}/${c.ws_slug}/settings/preferences#notifications`;
  const subject = `${items.length === 1 ? "1 Neuigkeit" : `${items.length} Neuigkeiten`} in ${c.ws_name}`;
  const footer = "Wann und ob du E-Mails bekommst, stellst du unter Einstellungen → Benachrichtigungen ein.";
  const text = `Hallo ${c.name},\n\n${items.map((i) => `• ${i}`).join("\n")}\n\nZur Inbox: ${url}\n\n${footer}\n${settings}`;
  const html = `<!doctype html><html lang="de"><body style="margin:0;padding:32px;background:#fafaf9;font-family:Inter,Arial,sans-serif;color:#1c1917">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7e5e4;border-radius:10px;padding:32px">
<h1 style="font-size:18px;margin:0 0 16px">${escape(subject)}</h1>
<ul style="font-size:14px;line-height:1.6;margin:0 0 24px;padding-left:18px">${items.map((i) => `<li>${escape(i)}</li>`).join("")}</ul>
<a href="${escape(url)}" style="display:inline-block;background:#9a4a16;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px">Zur Inbox</a>
<p style="font-size:12px;color:#78716c;margin:24px 0 0"><a href="${escape(settings)}" style="color:#78716c">${escape(footer)}</a></p>
</div></body></html>`;
  return { to: c.email, subject, text, html };
}

/**
 * "Instant" e-mails (ADR 015): unread notifications older than INSTANT_MAIL_DELAY_MIN minutes and not
 * mailed yet, one mail per person and workspace. Outside the person's quiet time only. Each
 * notification is claimed (emailed_at) before sending – a crash means one missed mail, never two.
 */
export async function runInstantMails(now = new Date()) {
  const due = await db.execute<Recipient & { user_id: string; workspace_id: string; timezone: string; quiet_start: string | null; quiet_end: string | null }>(sql`
    select distinct m.user_id, m.workspace_id, u.email, u.name, u.timezone, w.name as ws_name, w.slug as ws_slug, up.quiet_start, up.quiet_end
    from membership m
    join "user" u on u.id = m.user_id
    join workspace w on w.id = m.workspace_id and w.locked_at is null
    join user_pref up on up.user_id = m.user_id and up.workspace_id = m.workspace_id and up.email_notifications = 'instant'
    where m.status = 'active'
      and exists (
        select 1 from notification n
        where n.user_id = m.user_id and n.workspace_id = m.workspace_id and n.read_at is null and n.emailed_at is null
          and n.created_at < ${now.toISOString()}::timestamptz - make_interval(mins => ${INSTANT_MAIL_DELAY_MIN})
      )`);
  let sent = 0;
  for (const c of due) {
    if (isQuiet(now, c.quiet_start, c.quiet_end, c.timezone)) continue;
    try {
      const claimed = await db.execute<{ type: string; payload: Record<string, unknown>; actor: string | null; number: number | null; title: string | null; key: string | null }>(sql`
        with picked as (
          update notification set emailed_at = ${now.toISOString()}::timestamptz
          where user_id = ${c.user_id} and workspace_id = ${c.workspace_id} and read_at is null and emailed_at is null
            and created_at < ${now.toISOString()}::timestamptz - make_interval(mins => ${INSTANT_MAIL_DELAY_MIN})
          returning id, type, payload, actor_id, ticket_id, created_at
        )
        select n.type, n.payload, a.name as actor, t.number, t.title, p.key
        from picked n
        left join "user" a on a.id = n.actor_id
        left join ticket t on t.id = n.ticket_id
        left join project p on p.id = t.project_id
        order by n.created_at desc
        limit 20`);
      if (claimed.length === 0) continue;
      const items = claimed.map((l) => describeNotification({ type: l.type, actor: l.actor, key: l.key && l.number ? `${l.key}-${l.number}` : null, title: l.title, payload: l.payload ?? {} }));
      await sendMail(notificationMail(c, items));
      sent++;
    } catch (e) {
      console.error("instant mail: recipient skipped", e instanceof Error ? e.message : e);
    }
  }
  return { sent };
}

export async function runDailyDigest(now = new Date(), opts: { force?: boolean } = {}) {
  const { date: today, hour } = berlin(now);
  if (!opts.force && hour < DIGEST_HOUR) return { sent: 0, reminders: 0 };
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowIso = tomorrow.toISOString().slice(0, 10);
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayIso = yesterday.toISOString().slice(0, 10);

  // 1) "Due tomorrow" reminders for the main assignee and the further people – once per ticket,
  //    person and day.
  const reminders = await db.execute(sql`
    insert into notification (user_id, workspace_id, ticket_id, type, payload)
    select who.user_id, t.workspace_id, t.id, 'due_tomorrow', jsonb_build_object('due', ${tomorrowIso}::text)
    from ticket t
    cross join lateral (
      select t.assignee_id as user_id where t.assignee_id is not null
      union
      select ta.user_id from ticket_assignee ta where ta.ticket_id = t.id
    ) who
    join status s on s.id = t.status_id and s.category <> 'done'
    join project p on p.id = t.project_id and p.archived_at is null
    join membership m on m.workspace_id = t.workspace_id and m.user_id = who.user_id and m.status = 'active'
    where (t.due_at at time zone 'UTC')::date = ${tomorrowIso}::date
      and not exists (
        select 1 from notification n
        where n.ticket_id = t.id and n.user_id = who.user_id and n.type = 'due_tomorrow' and n.payload->>'due' = ${tomorrowIso}
      )
    returning id`);

  // 1b) Like ClickUp (feedback 2026-12-03): "starts today" on the start date and "was due" the day
  //     after an open task's due date – once per ticket, person and date.
  const more = await db.execute(sql`
    insert into notification (user_id, workspace_id, ticket_id, type, payload)
    select who.user_id, t.workspace_id, t.id, r.type, jsonb_build_object(r.key, r.day::text)
    from ticket t
    cross join lateral (
      select 'start_today'::text as type, 'start'::text as key, ${today}::date as day where (t.start_at at time zone 'UTC')::date = ${today}::date
      union all
      select 'overdue', 'due', ${yesterdayIso}::date where (t.due_at at time zone 'UTC')::date = ${yesterdayIso}::date
    ) r
    cross join lateral (
      select t.assignee_id as user_id where t.assignee_id is not null
      union
      select ta.user_id from ticket_assignee ta where ta.ticket_id = t.id
    ) who
    join status s on s.id = t.status_id and s.category <> 'done'
    join project p on p.id = t.project_id and p.archived_at is null
    join membership m on m.workspace_id = t.workspace_id and m.user_id = who.user_id and m.status = 'active'
    where ((t.start_at at time zone 'UTC')::date = ${today}::date or (t.due_at at time zone 'UTC')::date = ${yesterdayIso}::date)
      and not exists (
        select 1 from notification n
        where n.ticket_id = t.id and n.user_id = who.user_id and n.type = r.type and n.payload->>r.key = r.day::text
      )
    returning id`);

  // 2) Recipients who did not get today's summary yet and have unread news from the last 24 h or
  //    open tasks due today or overdue (like ClickUp's Daily Summary).
  const candidates = await db.execute<Candidate>(sql`
    select distinct m.user_id, m.workspace_id, u.email, u.name, w.name as ws_name, w.slug as ws_slug
    from membership m
    join "user" u on u.id = m.user_id
    join workspace w on w.id = m.workspace_id and w.locked_at is null
    left join user_pref up on up.user_id = m.user_id and up.workspace_id = m.workspace_id
    where m.status = 'active'
      and coalesce(up.email_notifications, 'daily') = 'daily'
      and up.last_digest_on is distinct from ${today}
      and (
        exists (
          select 1 from notification n
          where n.user_id = m.user_id and n.workspace_id = m.workspace_id and n.read_at is null
            and n.created_at > now() - interval '24 hours'
        )
        or exists (${myOpenTasks(sql`m.user_id`, sql`m.workspace_id`)} and (t.due_at at time zone 'UTC')::date <= ${today}::date)
      )`);

  let sent = 0;
  for (const c of candidates) {
    // One failing recipient (e.g. account deleted during the run) must not stop the others.
    try {
      sent += await sendDigestTo(c, today, tomorrowIso);
    } catch (e) {
      console.error("digest: recipient skipped", e instanceof Error ? e.message : e);
    }
  }

  return { sent, reminders: reminders.length + more.length };
}

type Candidate = { user_id: string; workspace_id: string; email: string; name: string; ws_name: string; ws_slug: string };

/**
 * Open tasks of a person (main or further assignee) in a visible, not archived space – the start of
 * a `select … from ticket t … where …` the caller narrows by due day. Personal spaces of others
 * stay out (ADR 023).
 */
function myOpenTasks(userId: SQL, workspaceId: SQL) {
  return sql`
    select t.id from ticket t
    join status s on s.id = t.status_id and s.category <> 'done'
    join project p on p.id = t.project_id and p.archived_at is null and (p.owner_user_id is null or p.owner_user_id = ${userId})
    where t.workspace_id = ${workspaceId} and t.due_at is not null
      and (t.assignee_id = ${userId} or exists (select 1 from ticket_assignee ta where ta.ticket_id = t.id and ta.user_id = ${userId}))`;
}

type DueRow = {
  number: number; title: string; key: string; due: string; due_time: string | null; status: string; color: string;
  space: string; folder: string | null; list: string | null; people: Array<{ id: string; name: string }> | null; total: string;
};

/** Tasks due today or overdue (up to SUMMARY_SECTION_MAX each) plus the counts for the header. */
async function dueTasks(c: Candidate, today: string, tomorrow: string) {
  const [counts] = await db.execute<{ today: string; tomorrow: string; overdue: string }>(sql`
    select count(*) filter (where d = ${today}::date) as today, count(*) filter (where d = ${tomorrow}::date) as tomorrow,
      count(*) filter (where d < ${today}::date) as overdue
    from (select (t2.due_at at time zone 'UTC')::date as d from ticket t2 where t2.id in (${myOpenTasks(sql`${c.user_id}`, sql`${c.workspace_id}::uuid`)})) x`);
  const rows = (overdue: boolean) =>
    db.execute<DueRow>(sql`
      select t.number, t.title, p.key, to_char(t.due_at at time zone 'UTC', 'YYYY-MM-DD') as due, t.due_time,
        s.name as status, s.color, p.name as space, f.name as folder, l.name as list,
        (select json_agg(json_build_object('id', u.id, 'name', u.name) order by x.ord, u.name)
           from (select t.assignee_id as id, 0 as ord where t.assignee_id is not null
                 union select ta.user_id, 1 from ticket_assignee ta where ta.ticket_id = t.id and ta.user_id is distinct from t.assignee_id) x
           join "user" u on u.id = x.id) as people,
        count(*) over () as total
      from ticket t
      join status s on s.id = t.status_id
      join project p on p.id = t.project_id
      left join task_list l on l.id = t.list_id
      left join space_folder f on f.id = l.folder_id
      where t.id in (${myOpenTasks(sql`${c.user_id}`, sql`${c.workspace_id}::uuid`)})
        and (t.due_at at time zone 'UTC')::date ${overdue ? sql`<` : sql`=`} ${today}::date
      order by ${overdue ? sql`t.due_at desc` : sql`t.due_time nulls last`}, t.priority desc, t.number
      limit ${SUMMARY_SECTION_MAX}`);
  const toTask = (r: DueRow): SummaryTask => ({
    key: `${r.key}-${r.number}`,
    projectKey: r.key,
    title: r.title,
    due: r.due,
    dueTime: r.due_time,
    status: { name: r.status, color: r.color },
    path: [r.space, r.folder, r.list].filter((p): p is string => Boolean(p)),
    people: r.people ?? [],
  });
  const [todayRows, overdueRows] = await Promise.all([rows(false), rows(true)]);
  return {
    counts: { today: Number(counts?.today ?? 0), tomorrow: Number(counts?.tomorrow ?? 0), overdue: Number(counts?.overdue ?? 0) },
    today: todayRows.map(toTask),
    overdue: overdueRows.map(toTask),
  };
}

async function sendDigestTo(c: Candidate, today: string, tomorrow: string): Promise<number> {
  // Atomic claim: only one run (or instance) sends today's digest for this person.
  const claimed = await db.execute(sql`
    insert into user_pref (user_id, workspace_id, last_digest_on) values (${c.user_id}, ${c.workspace_id}, ${today})
    on conflict (user_id, workspace_id) do update set last_digest_on = excluded.last_digest_on
      where user_pref.last_digest_on is distinct from excluded.last_digest_on
    returning user_id`);
  if (claimed.length === 0) return 0;

  const lines = await db.execute<{ type: string; payload: Record<string, unknown>; actor: string | null; number: number | null; title: string | null; key: string | null }>(sql`
    select n.type, n.payload, a.name as actor, t.number, t.title, p.key
    from notification n
    left join "user" a on a.id = n.actor_id
    left join ticket t on t.id = n.ticket_id
    left join project p on p.id = t.project_id
    where n.user_id = ${c.user_id} and n.workspace_id = ${c.workspace_id} and n.read_at is null
      and n.created_at > now() - interval '24 hours'
    order by n.created_at desc
    limit 20`);
  const news = lines.map((l) => describeNotification({ type: l.type, actor: l.actor, key: l.key && l.number ? `${l.key}-${l.number}` : null, title: l.title, payload: l.payload ?? {} }));
  const summary: DailySummary = { name: c.name, workspaceName: c.ws_name, appUrl: env.APP_URL, slug: c.ws_slug, news, ...(await dueTasks(c, today, tomorrow)) };
  if (!hasContent(summary)) return 0;
  try {
    await sendMail({ to: c.email, subject: summarySubject(summary), text: summaryText(summary), html: summaryHtml(summary) });
    return 1;
  } catch (e) {
    // Logged without personal data; the claim stays – better one missed digest than duplicates.
    console.error("digest: mail failed", e instanceof Error ? e.message : e);
    return 0;
  }
}
