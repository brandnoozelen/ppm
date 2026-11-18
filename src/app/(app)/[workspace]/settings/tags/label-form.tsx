"use client";

import { useActionState } from "react";
import type { LabelWithCount } from "@/db/queries/labels";
import { Button } from "@/components/ui/button";
import { Close } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { MAX_LABEL_NAME } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";
import { createTagAction, deleteLabelAction, updateLabelAction, type LabelActionState } from "./actions";
import deLabels from "@/lib/i18n/de/labels";

const MESSAGES = { labels: deLabels };

/** One label: name and color edit in place, delete asks first (tickets lose the label). */
export function LabelRowForm({ workspaceId, label }: { workspaceId: string; label: LabelWithCount }) {
  const t = useT(MESSAGES);
  const [state, save, saving] = useActionState<LabelActionState, FormData>(updateLabelAction, {});
  const [removeState, remove, removing] = useActionState<LabelActionState, FormData>(deleteLabelAction, {});
  const error = state.error ?? removeState.error;
  const id = `label-${label.id}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={save} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="labelId" value={label.id} />
        <label htmlFor={`${id}-color`} className="sr-only">{t.labels.color(label.name)}</label>
        <input id={`${id}-color`} name="color" type="color" defaultValue={label.color.toLowerCase()} className="size-8 shrink-0 cursor-pointer rounded-[var(--radius-badge)] border border-border bg-transparent p-0.5" />
        <label htmlFor={`${id}-name`} className="sr-only">{t.labels.name(label.name)}</label>
        <input
          id={`${id}-name`}
          name="name"
          defaultValue={label.name}
          maxLength={MAX_LABEL_NAME}
          required
          className="h-8 min-w-0 flex-1 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm"
        />
        <span className="w-20 shrink-0 text-xs text-muted tabular-nums">{t.labels.tickets(label.tickets)}</span>
        <Button type="submit" size="sm" disabled={saving}>{t.labels.save}</Button>
      </form>
      <form
        action={remove}
        onSubmit={(e) => {
          if (!window.confirm(t.labels.removeConfirm(label.name, label.tickets))) e.preventDefault();
        }}
      >
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="labelId" value={label.id} />
        <Button type="submit" size="sm" variant="ghost" disabled={removing} aria-label={t.labels.remove(label.name)}>
          <Close size={14} />
        </Button>
      </form>
      <span role={error ? "alert" : "status"} className={cn("basis-full text-xs empty:hidden", error ? "text-prio-urgent-ink" : "text-status-done-ink")}>
        {error ?? state.success ?? ""}
      </span>
    </div>
  );
}

/** Read-only row for members (renaming and deleting change every project: admins only). */
export function LabelView({ label }: { label: LabelWithCount }) {
  const t = useT(MESSAGES);
  return (
    <div className="flex items-center gap-3 py-1 text-sm">
      <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: label.color }} />
      <span className="flex-1">{label.name}</span>
      <span className="text-xs text-muted tabular-nums">{t.labels.tickets(label.tickets)}</span>
    </div>
  );
}

const COLORS = Object.values(PALETTE);

/** `index`: number of existing tags – the color suggestion walks through the palette. */
export function NewTagForm({ workspaceId, index }: { workspaceId: string; index: number }) {
  const t = useT(MESSAGES);
  const [state, action, pending] = useActionState<LabelActionState, FormData>(createTagAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" key={state.success ?? "new"}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <label htmlFor="new-tag-color" className="sr-only">{t.labels.newColor}</label>
      <input id="new-tag-color" name="color" type="color" defaultValue={COLORS[index % COLORS.length]!.toLowerCase()} className="size-8 shrink-0 cursor-pointer rounded-[var(--radius-badge)] border border-border bg-transparent p-0.5" />
      <label htmlFor="new-tag-name" className="sr-only">{t.labels.newName}</label>
      <input id="new-tag-name" name="name" required maxLength={MAX_LABEL_NAME} placeholder={t.labels.newName} className="h-8 min-w-0 flex-1 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm" />
      <Button type="submit" size="sm" variant="primary" disabled={pending}>{t.labels.add}</Button>
      <span role={state.error ? "alert" : "status"} className={cn("basis-full text-xs empty:hidden", state.error ? "text-prio-urgent-ink" : "text-status-done-ink")}>
        {state.error ?? state.success ?? ""}
      </span>
    </form>
  );
}
