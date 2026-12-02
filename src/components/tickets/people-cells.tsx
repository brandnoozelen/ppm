"use client";

// "Verantwortlich" and person groups in list rows (ADR 024). Loaded after the page (next/dynamic in
// ticket-list) so the space page stays within the JS budget.
import { Avatar } from "@/components/ui/avatar";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { ExtraAssigneeStack } from "./people-stack";
import dePeople from "@/lib/i18n/de/people";
import deTicket from "@/lib/i18n/de/ticket";

const MESSAGES = { people: dePeople, ticket: deTicket };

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
        <span key={g.id} className="inline-flex min-w-0 items-center gap-1 rounded-[var(--radius-badge)] border border-border px-1.5 text-xs text-secondary" title={t.people.groupMembers(g.name, g.memberIds.length)}>
          <GroupDot color={g.color} />
          <span className="truncate">{g.name}</span>
        </span>
      ))}
      {rest > 0 ? (
        <span className="text-xs text-muted" title={chosen.slice(max).map((g) => g.name).join(", ")}>
          +{rest}
          <span className="sr-only"> ({t.people.groups})</span>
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
        <span title={t.people.creatorAlways(author.name)} className="inline-flex shrink-0">
          <Avatar user={author} size="sm" className="ring-2 ring-content" />
          <span className="sr-only">{t.people.creatorAlways(author.name)}</span>
        </span>
      ) : null}
      <span className={author ? "-ml-1 inline-flex" : "inline-flex"}>
        <ExtraAssigneeStack ids={ids} max={Math.max(0, max - (author ? 1 : 0))} onRemove={onRemove} />
      </span>
    </span>
  );
}
