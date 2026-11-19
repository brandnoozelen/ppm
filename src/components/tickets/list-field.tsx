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
    </>
  );
}
