"use client";

import { useState } from "react";
import type { TicketRow } from "@/db/queries/tickets";
import { useLocale, useT } from "@/lib/i18n/client";
import { intlLocale } from "@/lib/i18n/locale";
import { dueFromTiming, MAX_TIMING_RULE } from "@/lib/timing";
import type { TicketPatch } from "@/lib/validation/ticket";
import { useProjectInfo } from "./context";
import deTiming from "@/lib/i18n/de/timing";

const MESSAGES = { timing: deTiming };

/**
 * "Timing" in the task details (ADR 022): the key date (another task of the space, like the
 * "Timings" list of a box folder) and the rule in words. A new key date or rule sets the due date
 * on the server; the line below says what the rule gives.
 */
export function TimingField({ ticket, tickets, ticketKey, onPatch }: { ticket: TicketRow; tickets: TicketRow[]; ticketKey: string; onPatch: (patch: TicketPatch) => void }) {
  const t = useT(MESSAGES);
  const locale = useLocale();
  const { lists } = useProjectInfo();
  const [rule, setRule] = useState(ticket.timingRule ?? "");
  // A new task or a rule saved elsewhere replaces the draft (React: adjust state while rendering).
  const [seen, setSeen] = useState(`${ticket.id}|${ticket.timingRule ?? ""}`);
  if (seen !== `${ticket.id}|${ticket.timingRule ?? ""}`) {
    setSeen(`${ticket.id}|${ticket.timingRule ?? ""}`);
    setRule(ticket.timingRule ?? "");
  }

  // Candidates: tasks of the same folder (the box), else of the same list area; never the task itself
  // or tasks that hang on it.
  const folderOf = (listId: string | null) => (listId ? (lists.find((l) => l.id === listId)?.folderId ?? null) : null);
  const folder = folderOf(ticket.listId);
  const candidates = tickets.filter(
    (x) => x.id !== ticket.id && x.timingAnchorId !== ticket.id && !x.id.startsWith("temp-") && (x.id === ticket.timingAnchorId || (folder ? folderOf(x.listId) === folder : !folderOf(x.listId))),
  );
  const anchor = tickets.find((x) => x.id === ticket.timingAnchorId) ?? null;
  const listName = (id: string | null) => (id ? (lists.find((l) => l.id === id)?.name ?? "") : "");
  // Lists named like "Timings" first: that is where the key dates live.
  const sorted = [...candidates].sort((a, b) => Number(/timing/i.test(listName(b.listId))) - Number(/timing/i.test(listName(a.listId))) || a.title.localeCompare(b.title));
  const gives = anchor ? dueFromTiming(anchor.dueDate, rule, anchor.title) : null;
  const format = (day: string) => new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));

  const save = () => {
    const next = rule.replace(/\s+/g, " ").trim() || null;
    if (next !== ticket.timingRule) onPatch({ timingRule: next });
  };

  return (
    <>
      <dt className="self-start pt-1.5 text-muted">{t.timing.timing}</dt>
      <dd className="flex min-w-0 flex-col gap-0.5 py-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <select
            value={ticket.timingAnchorId ?? ""}
            aria-label={t.timing.anchorOf(ticketKey)}
            onChange={(e) => onPatch({ timingAnchorId: e.target.value || null })}
            className="h-7 max-w-full min-w-0 cursor-pointer rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover"
          >
            <option value="">{t.timing.noAnchor}</option>
            {sorted.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
                {listName(x.listId) ? ` · ${listName(x.listId)}` : ""}
              </option>
            ))}
          </select>
          {ticket.timingAnchorId ? (
            <input
              value={rule}
              maxLength={MAX_TIMING_RULE}
              onChange={(e) => setRule(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  save();
                }
              }}
              aria-label={t.timing.ruleOf(ticketKey)}
              placeholder={t.timing.rulePlaceholder}
              className="h-7 min-w-0 flex-1 rounded-[var(--radius-badge)] bg-transparent px-1.5 text-sm placeholder:text-muted hover:bg-hover"
            />
          ) : null}
        </div>
        {anchor ? (
          <p className="px-1 text-xs text-muted">{!anchor.dueDate ? t.timing.noAnchorDate : gives ? t.timing.gives(format(gives)) : t.timing.manual}</p>
        ) : null}
        {ticket.timingFollowers > 0 ? <p className="px-1 text-xs text-muted">{t.timing.followers(ticket.timingFollowers)}</p> : null}
      </dd>
    </>
  );
}
