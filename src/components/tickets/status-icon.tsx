"use client";

// Status icons like ClickUp (feedback 2026-12-01) – the icon before the title of a list row and in the
// group header. Loaded with next/dynamic (rendered on the server, script after the page) to keep the
// space page within the JS budget.
import { Dropdown } from "@/components/ui/dropdown";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { paletteColorFromHex, type PaletteColor } from "@/lib/palette";
import { useProjectInfo } from "./context";
import type { StatusOption } from "./list-model";
import { StatusSwatch } from "./pickers";
import { DEFAULT_COLOR_TONE, StatusLabel } from "./ticket-ui";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { ticket: deTicket };

// Icon colors with ≥ 3:1 on the content background (the "-ink" tokens), same choice as statusTone.
const INK = { open: "text-status-open-ink", active: "text-status-active-ink", review: "text-status-review-ink", done: "text-status-done-ink" } as const;
const PALETTE_INK: Record<PaletteColor, string> = {
  coral: "text-p-coral-ink",
  orange: "text-p-orange-ink",
  sun: "text-p-sun-ink",
  lime: "text-p-lime-ink",
  mint: "text-p-mint-ink",
  turquoise: "text-p-turquoise-ink",
  blue: "text-p-blue-ink",
  indigo: "text-p-indigo-ink",
  violet: "text-status-review-ink",
  pink: "text-p-pink-ink",
  berry: "text-p-berry-ink",
  slate: "text-p-slate-ink",
};

/** Text color class for a status icon in a row – the status hue, readable on the page. */
function statusInk(status: Pick<StatusOption, "name" | "color" | "category">): string {
  const hex = status.color.toUpperCase();
  const known = DEFAULT_COLOR_TONE[hex];
  if (known) return INK[known];
  const palette = paletteColorFromHex(hex);
  if (palette) return PALETTE_INK[palette];
  if (status.category === "active" && /review|prüf|abnahme/i.test(status.name)) return INK.review;
  return INK[status.category];
}

/**
 * Status icon like ClickUp (feedback 2026-12-01): an empty ring for open, a half-filled ring for in
 * progress, a filled circle with a check for done (`filled={false}`: ring with check, for labels).
 * Decorative; the button or label around it carries the name.
 */
export function StatusIcon({ category, filled = true, size = 14, className }: { category: StatusOption["category"]; filled?: boolean; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden className={cn("shrink-0", className)}>
      {category === "done" && filled ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M4.9 8.3l2 2 4.2-4.4" fill="none" stroke="var(--content)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          {category === "active" ? <path d="M8 4.2a3.8 3.8 0 0 1 0 7.6z" fill="currentColor" /> : null}
          {category === "done" ? <path d="M5.2 8.2l1.8 1.8 3.8-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
        </>
      )}
    </svg>
  );
}

/** The status label of a group header with its icon in front. */
export function GroupStatusLabel({ status }: { status: StatusOption }) {
  return <StatusLabel status={status} icon={<StatusIcon category={status.category} filled={false} size={12} />} />;
}

/** The status icon before a row's title: a click opens the statuses; the name is the button's label and tooltip. */
export function RowStatus({ value, ticketLabel, onChange }: { value: string; ticketLabel: string; onChange: (statusId: string) => void }) {
  const t = useT(MESSAGES);
  const { statuses } = useProjectInfo();
  const current = statuses.find((s) => s.id === value);
  if (!current) return null;
  return (
    // Phones show the status in the line under the title (MobileMeta).
    <span className="hidden md:inline-flex">
    <Dropdown
      trigger={
        <span title={current.name} className={cn("inline-flex", statusInk(current))}>
          <StatusIcon category={current.category} size={16} />
        </span>
      }
      triggerLabel={t.ticket.statusOf(ticketLabel, current.name)}
      triggerClassName="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-badge)] hover:bg-hover aria-expanded:bg-hover"
      items={statuses.map((s) => ({ label: s.name, icon: <StatusSwatch status={s} />, onSelect: () => s.id !== value && onChange(s.id) }))}
    />
    </span>
  );
}
