"use client";

// Avatars of the further people on a ticket (ADR 009) for list rows and board cards – apart from the
// detail's editor (./people-parts.tsx), so the space page does not load the editor up front.
import { Avatar } from "@/components/ui/avatar";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { RemoveX } from "./pickers";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { ticket: deTicket };

/** Avatars of the further people (at most `max`, then "+n"). Renders nothing without any. */
export function ExtraAssigneeStack({ ids, max = 2, onRemove }: { ids: string[]; max?: number; onRemove?: (id: string) => void }) {
  const t = useT(MESSAGES);
  const { members } = useProjectInfo();
  const people = ids.map((id) => members.find((m) => m.id === id)).filter((m) => m !== undefined);
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="inline-flex shrink-0 items-center -space-x-1">
      {shown.map((m) =>
        onRemove ? (
          <span key={m.id} className="group/rm relative inline-flex">
            <Avatar user={m} size="sm" className="ring-2 ring-content" />
            <RemoveX label={t.ticket.removePerson(m.name)} onClick={() => onRemove(m.id)} />
          </span>
        ) : (
          <Avatar key={m.id} user={m} size="sm" className="ring-2 ring-content" />
        ),
      )}
      {rest > 0 ? (
        <span className="pl-1.5 text-xs text-muted" title={people.slice(max).map((m) => m.name).join(", ")}>
          +{rest}
          <span className="sr-only"> ({t.ticket.morePeople(rest)})</span>
        </span>
      ) : null}
    </span>
  );
}

