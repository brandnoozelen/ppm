"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createStatusAction } from "@/app/(app)/[workspace]/actions";
import { updateSubtaskAction } from "@/app/(app)/[workspace]/ticket-actions";
import { Plus } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { useParts, usePartMutation } from "./use-parts";
import deCommon from "@/lib/i18n/de/common";
import deList from "@/lib/i18n/de/list";

const MESSAGES = { common: deCommon, list: deList };
// Same look as the ghost rows in list-extras.tsx (not imported: both load lazily, see there).
const ghostRow = "inline-flex items-center gap-1.5 rounded-[var(--radius-badge)] px-2 py-1 text-sm text-muted hover:bg-hover hover:text-text";

// Loaded on demand (next/dynamic) to keep the project page within the JS budget: the new-status
// form for admins and the unfolded subtasks of the list (docs/ONBOARDING.md §4).

/** "+ Neuer Status" under the list (admins only); goes before the done statuses. */
export function NewStatusRow({ workspaceId, projectKey }: { workspaceId: string; projectKey: string }) {
  const t = useT(MESSAGES);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createStatusAction, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={cn(ghostRow, "px-3")}>
        <Plus size={12} />
        {t.list.newStatus}
      </button>
    );
  }
  return (
    <form ref={form} action={action} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="projectKey" value={projectKey} />
      <input type="hidden" name="color" value="#3B82F6" />
      <input type="hidden" name="category" value="active" />
      <input
        autoFocus
        name="name"
        required
        maxLength={50}
        aria-label={t.list.newStatusName}
        aria-describedby="new-status-hint"
        placeholder={t.list.newStatusName}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="h-8 w-56 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm"
      />
      <button type="submit" disabled={pending} className="h-8 rounded-[var(--radius-field)] bg-accent px-3 text-sm font-medium text-accent-contrast hover:bg-accent-hover disabled:opacity-50">
        {t.common.create}
      </button>
      <span id="new-status-hint" className="w-full text-xs text-muted">
        {state.fieldErrors?.name ?? state.error ?? t.list.newStatusHint}
      </span>
    </form>
  );
}

/** Checklist of one ticket under its row (loaded when the switch is on); items can be ticked off here. */
export function SubtaskRows({ workspaceId, ticketId, ticketKey, colSpan }: { workspaceId: string; ticketId: string; ticketKey: string; colSpan: number }) {
  const t = useT(MESSAGES);
  const { project } = useProjectInfo();
  const { data } = useParts(workspaceId, ticketId);
  const toggle = usePartMutation(
    workspaceId,
    project.id,
    ticketId,
    (i: { id: string; done: boolean }) => updateSubtaskAction({ workspaceId, subtaskId: i.id, done: i.done }),
    (p, i) => ({ ...p, subtasks: p.subtasks.map((s) => (s.id === i.id ? { ...s, done: i.done } : s)) }),
  );
  return (
    <tr className="border-b border-border-subtle bg-hover">
      <td />
      <td colSpan={colSpan} className="py-1.5 pl-6">
        {data ? (
          <ul aria-label={t.list.subtasksOf(ticketKey)} className="flex flex-col gap-0.5 text-sm">
            {data.subtasks.map((s) => (
              <li key={s.id}>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--radius-badge)] px-1 hover:bg-content">
                  <input
                    type="checkbox"
                    checked={s.done}
                    onChange={(e) => toggle.mutate({ id: s.id, done: e.target.checked })}
                    className="size-3.5 accent-[var(--status-done)]"
                  />
                  <span className={cn(s.done && "text-muted line-through")}>{s.title}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-xs text-muted">{t.list.subtasksLoading}</span>
        )}
      </td>
    </tr>
  );
}

