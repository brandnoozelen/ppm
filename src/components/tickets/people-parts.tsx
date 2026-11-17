"use client";

// Further people on a ticket besides the main assignee (ADR 009): editor in the ticket detail and
// a small avatar stack for list rows and board cards.

import { Avatar } from "@/components/ui/avatar";
import { Dropdown } from "@/components/ui/dropdown";
import { Close, Plus } from "@/components/ui/icons";
import { useT } from "@/lib/i18n/client";
import { MAX_EXTRA_ASSIGNEES } from "@/lib/limits";
import { useProjectInfo } from "./context";
import deMembers from "@/lib/i18n/de/members";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { members: deMembers, ticket: deTicket };

type Props = {
  value: string[];
  /** Main assignee: never offered as a further person. */
  mainAssignee: string | null;
  ticketLabel: string;
  onChange: (ids: string[]) => void;
};

export function ExtraAssignees({ value, mainAssignee, ticketLabel, onChange }: Props) {
  const t = useT(MESSAGES);
  const { members, currentUserId } = useProjectInfo();
  const people = value.map((id) => members.find((m) => m.id === id)).filter((m) => m !== undefined);
  const candidates = members.filter((m) => m.id !== mainAssignee && !value.includes(m.id));
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-1" aria-label={t.ticket.extraAssignees}>
      {people.map((m) => (
        <li key={m.id} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-[var(--radius-badge)] pl-1.5 text-sm text-secondary hover:bg-hover">
          <Avatar user={m} size="sm" />
          <span className="truncate">{m.name}</span>
          <button
            type="button"
            aria-label={t.ticket.removePerson(m.name)}
            onClick={() => onChange(value.filter((id) => id !== m.id))}
            className="inline-flex size-6 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:text-primary"
          >
            <Close size={12} />
          </button>
        </li>
      ))}
      {value.length < MAX_EXTRA_ASSIGNEES && candidates.length > 0 ? (
        <li>
          <Dropdown
            trigger={
              <span className="inline-flex items-center gap-1 text-muted">
                <Plus size={14} />
                {people.length === 0 ? t.ticket.addPerson : null}
              </span>
            }
            triggerLabel={t.ticket.addPersonTo(ticketLabel)}
            triggerClassName="inline-flex h-7 items-center rounded-[var(--radius-badge)] px-1.5 text-sm hover:bg-hover aria-expanded:bg-hover"
            items={candidates.map((m) => ({
              label: m.id === currentUserId ? `${m.name} (${t.members.you})` : m.name,
              icon: <Avatar user={m} size="sm" />,
              onSelect: () => onChange([...value, m.id]),
            }))}
          />
        </li>
      ) : null}
    </ul>
  );
}

/** Avatars of the further people (at most `max`, then "+n"). Renders nothing without any. */
export function ExtraAssigneeStack({ ids, max = 2 }: { ids: string[]; max?: number }) {
  const t = useT(MESSAGES);
  const { members } = useProjectInfo();
  const people = ids.map((id) => members.find((m) => m.id === id)).filter((m) => m !== undefined);
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="inline-flex shrink-0 items-center -space-x-1">
      {shown.map((m) => (
        <Avatar key={m.id} user={m} size="sm" className="ring-2 ring-content" />
      ))}
      {rest > 0 ? (
        <span className="pl-1.5 text-xs text-muted" title={people.slice(max).map((m) => m.name).join(", ")}>
          +{rest}
          <span className="sr-only"> ({t.ticket.morePeople(rest)})</span>
        </span>
      ) : null}
    </span>
  );
}
