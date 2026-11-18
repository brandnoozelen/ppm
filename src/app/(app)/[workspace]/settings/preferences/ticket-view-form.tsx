"use client";

import { usePrefs } from "@/components/shell/prefs-context";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { TICKET_VIEWS } from "@/lib/ticket-view";
import dePreferences from "@/lib/i18n/de/preferences";

const MESSAGES = { preferences: dePreferences };

/** Big window or docked panel (ADR 011) – the same choice as the icon in the ticket header. */
export function TicketViewForm() {
  const t = useT(MESSAGES);
  const { ticketView, setTicketView } = usePrefs();
  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label={t.preferences.ticketView} className="flex flex-wrap gap-2">
        {TICKET_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={ticketView === v}
            onClick={() => setTicketView(v)}
            className={cn("h-10 rounded-[var(--radius-field)] border px-4 text-sm font-medium", ticketView === v ? "border-accent bg-accent text-accent-contrast" : "border-border bg-content hover:bg-hover")}
          >
            {t.preferences.ticketViews[v]}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">{t.preferences.ticketViewHint}</p>
    </div>
  );
}
