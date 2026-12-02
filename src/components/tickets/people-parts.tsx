"use client";

// Further people on a ticket besides the main assignee (ADR 009), the responsible people and the
// person groups (ADR 024): editors in the ticket detail (loaded with the detail); the avatar stacks
// for list rows and board cards are in ./people-stack.tsx.

import { Avatar } from "@/components/ui/avatar";
import { Dropdown } from "@/components/ui/dropdown";
import { Close, Plus } from "@/components/ui/icons";
import { useT } from "@/lib/i18n/client";
import { MAX_EXTRA_ASSIGNEES, MAX_EXTRA_RESPONSIBLES, MAX_GROUPS_PER_TICKET } from "@/lib/limits";
import { GroupDot } from "./people-cells";
import { useProjectInfo } from "./context";
import deMembers from "@/lib/i18n/de/members";
import dePeople from "@/lib/i18n/de/people";
import dePeopleEdit from "@/lib/i18n/de/peopleEdit";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { members: deMembers, people: dePeople, peopleEdit: dePeopleEdit, ticket: deTicket };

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

/**
 * "Verantwortlich" (ADR 024): the creator always counts and has no remove button; further people
 * can be added and removed (never the creator again).
 */
export function Responsibles({ creator, value, ticketLabel, onChange }: { creator: string | null; value: string[]; ticketLabel: string; onChange: (ids: string[]) => void }) {
  const t = useT(MESSAGES);
  const { members, currentUserId } = useProjectInfo();
  const author = creator ? members.find((m) => m.id === creator) : undefined;
  const people = value.map((id) => members.find((m) => m.id === id)).filter((m) => m !== undefined);
  const candidates = members.filter((m) => m.id !== creator && !value.includes(m.id));
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-1" aria-label={t.people.responsible}>
      {author ? (
        <li className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-[var(--radius-badge)] px-1.5 text-sm text-secondary" title={t.people.creatorAlways(author.name)}>
          <Avatar user={author} size="sm" />
          <span className="truncate">{author.name}</span>
          <span className="text-xs text-muted">({t.peopleEdit.creator})</span>
          <span className="sr-only">{t.people.creatorAlways(author.name)}</span>
        </li>
      ) : null}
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
      {value.length < MAX_EXTRA_RESPONSIBLES && candidates.length > 0 ? (
        <li>
          <Dropdown
            trigger={
              <span className="inline-flex items-center gap-1 text-muted">
                <Plus size={14} />
                {people.length === 0 && !author ? t.ticket.addPerson : null}
              </span>
            }
            triggerLabel={t.peopleEdit.addResponsibleTo(ticketLabel)}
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

/** Person groups on a task (ADR 024): a badge per group with remove, a menu to add one. */
export function GroupAssignees({ value, ticketLabel, onChange }: { value: string[]; ticketLabel: string; onChange: (ids: string[]) => void }) {
  const t = useT(MESSAGES);
  const { groups } = useProjectInfo();
  const chosen = value.map((id) => groups.find((g) => g.id === id)).filter((g) => g !== undefined);
  const candidates = groups.filter((g) => !value.includes(g.id));
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-1" aria-label={t.people.groups}>
      {chosen.map((g) => (
        <li key={g.id} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-[var(--radius-badge)] pl-1.5 text-sm text-secondary hover:bg-hover">
          <GroupDot color={g.color} />
          <span className="truncate" title={t.people.groupMembers(g.name, g.memberIds.length)}>{g.name}</span>
          <button
            type="button"
            aria-label={t.peopleEdit.removeGroup(g.name)}
            onClick={() => onChange(value.filter((id) => id !== g.id))}
            className="inline-flex size-6 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:text-primary"
          >
            <Close size={12} />
          </button>
        </li>
      ))}
      {value.length < MAX_GROUPS_PER_TICKET && candidates.length > 0 ? (
        <li>
          <Dropdown
            trigger={
              <span className="inline-flex items-center gap-1 text-muted">
                <Plus size={14} />
                {chosen.length === 0 ? t.peopleEdit.addGroup : null}
              </span>
            }
            triggerLabel={t.peopleEdit.addGroupTo(ticketLabel)}
            triggerClassName="inline-flex h-7 items-center rounded-[var(--radius-badge)] px-1.5 text-sm hover:bg-hover aria-expanded:bg-hover"
            items={candidates.map((g) => ({ label: g.name, icon: <GroupDot color={g.color} />, onSelect: () => onChange([...value, g.id]) }))}
          />
        </li>
      ) : null}
    </ul>
  );
}
