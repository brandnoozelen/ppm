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

/** The color mark of a person group (the name always stands next to it). */
export function GroupDot({ color }: { color: string }) {
  return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

/** Person groups of a task (ADR 024) as small name badges (at most `max`, then "+n"). Nothing without any. */
export function GroupStack({ ids, max = 1 }: { ids: string[]; max?: number }) {
  const t = useT(MESSAGES);
  const { groups } = useProjectInfo();
  const chosen = ids.map((id) => groups.find((g) => g.id === id)).filter((g) => g !== undefined);
  if (chosen.length === 0) return null;
  const shown = chosen.slice(0, max);
  const rest = chosen.length - shown.length;
  return (
    <span className="ml-1 inline-flex min-w-0 shrink items-center gap-1">
      {shown.map((g) => (
        <span key={g.id} className="inline-flex min-w-0 items-center gap-1 rounded-[var(--radius-badge)] border border-border px-1.5 text-xs text-secondary" title={t.ticket.groupMembers(g.name, g.memberIds.length)}>
          <GroupDot color={g.color} />
          <span className="truncate">{g.name}</span>
        </span>
      ))}
      {rest > 0 ? (
        <span className="text-xs text-muted" title={chosen.slice(max).map((g) => g.name).join(", ")}>
          +{rest}
          <span className="sr-only"> ({t.ticket.groups})</span>
        </span>
      ) : null}
    </span>
  );
}

/**
 * "Verantwortlich" (ADR 024) for list rows: the creator first (always, no remove), then the further
 * people (removable when `onRemove` is given).
 */
export function ResponsibleStack({ creator, ids, max = 3, onRemove }: { creator: string | null; ids: string[]; max?: number; onRemove?: (id: string) => void }) {
  const t = useT(MESSAGES);
  const { members } = useProjectInfo();
  const author = creator ? members.find((m) => m.id === creator) : undefined;
  if (!author && ids.length === 0) return <span aria-hidden className="text-xs text-muted">–</span>;
  return (
    <span className="inline-flex min-w-0 items-center">
      {author ? (
        <span title={t.ticket.creatorAlways(author.name)} className="inline-flex shrink-0">
          <Avatar user={author} size="sm" className="ring-2 ring-content" />
          <span className="sr-only">{t.ticket.creatorAlways(author.name)}</span>
        </span>
      ) : null}
      <span className={author ? "-ml-1 inline-flex" : "inline-flex"}>
        <ExtraAssigneeStack ids={ids} max={Math.max(0, max - (author ? 1 : 0))} onRemove={onRemove} />
      </span>
    </span>
  );
}
