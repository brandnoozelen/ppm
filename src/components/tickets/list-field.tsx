"use client";

import type { TicketRow } from "@/db/queries/tickets";
import { useT } from "@/lib/i18n/client";
import type { TicketPatch } from "@/lib/validation/ticket";
import { useProjectInfo } from "./context";
import deLists from "@/lib/i18n/de/lists";

const MESSAGES = { lists: deLists };

/** "Liste" in the task details (ADR 018): moves the task (and its subtasks) to another list of the space. */
export function ListField({ ticket, ticketKey, onPatch }: { ticket: TicketRow; ticketKey: string; onPatch: (patch: TicketPatch) => void }) {
  const t = useT(MESSAGES);
  const { lists, spaceFolders } = useProjectInfo();
  if (lists.length === 0 && !ticket.listId) return null;
  return (
    <>
      <dt className="text-muted">{t.lists.list}</dt>
      <dd className="min-w-0">
        <select
          value={ticket.listId ?? ""}
          aria-label={`${t.lists.list} ${ticketKey}`}
          onChange={(e) => onPatch({ listId: e.target.value || null })}
          className="h-7 max-w-full cursor-pointer rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover"
        >
          <option value="">{t.lists.noList}</option>
          {spaceFolders.map((f) => {
            const inFolder = lists.filter((l) => l.folderId === f.id);
            return inFolder.length ? (
              <optgroup key={f.id} label={f.name}>
                {inFolder.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </optgroup>
            ) : null;
          })}
          {lists.filter((l) => !l.folderId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </dd>
      <AlsoInLists ticket={ticket} ticketKey={ticketKey} onPatch={onPatch} />
    </>
  );
}

/** "Auch in" (Sprint 12, ClickUp's "Hinzufügen zu"): further lists of the space the task shows in. */
function AlsoInLists({ ticket, ticketKey, onPatch }: { ticket: TicketRow; ticketKey: string; onPatch: (patch: TicketPatch) => void }) {
  const t = useT(MESSAGES);
  const { lists, spaceFolders } = useProjectInfo();
  const label = (id: string) => {
    const l = lists.find((x) => x.id === id);
    const folder = l?.folderId ? spaceFolders.find((f) => f.id === l.folderId)?.name : null;
    return l ? (folder ? `${folder} / ${l.name}` : l.name) : "?";
  };
  const free = lists.filter((l) => l.id !== ticket.listId && !ticket.extraListIds.includes(l.id));
  if (ticket.extraListIds.length === 0 && free.length === 0) return null;
  return (
    <>
      <dt className="self-start pt-1.5 text-muted">{t.lists.alsoIn}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5 py-1">
        {ticket.extraListIds.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full border border-border py-0.5 pr-1 pl-2 text-xs">
            {label(id)}
            <button
              type="button"
              onClick={() => onPatch({ extraListIds: ticket.extraListIds.filter((x) => x !== id) })}
              aria-label={t.lists.removeFromList(label(id), ticketKey)}
              className="rounded-full px-1 text-muted hover:bg-hover hover:text-text"
            >
              ×
            </button>
          </span>
        ))}
        {free.length > 0 ? (
          <select
            value=""
            aria-label={t.lists.addToList(ticketKey)}
            onChange={(e) => {
              if (e.target.value) onPatch({ extraListIds: [...ticket.extraListIds, e.target.value] });
            }}
            className="h-7 max-w-48 cursor-pointer rounded-[var(--radius-badge)] bg-transparent px-1 text-xs text-accent-strong hover:bg-hover"
          >
            <option value="">{t.lists.addToListShort}</option>
            {free.map((l) => (
              <option key={l.id} value={l.id}>{label(l.id)}</option>
            ))}
          </select>
        ) : null}
      </dd>
    </>
  );
}
