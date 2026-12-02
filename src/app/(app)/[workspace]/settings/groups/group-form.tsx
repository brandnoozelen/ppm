"use client";

import { useActionState } from "react";
import type { GroupWithCount } from "@/db/queries/groups";
import type { MemberOption } from "@/db/queries/tickets";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Close } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { MAX_GROUP_NAME } from "@/lib/limits";
import { PALETTE } from "@/lib/palette";
import { createGroupAction, deleteGroupAction, updateGroupAction, type GroupActionState } from "./actions";
import deGroups from "@/lib/i18n/de/groups";

const MESSAGES = { groups: deGroups };
const COLORS = Object.values(PALETTE);
const field = "h-8 min-w-0 flex-1 rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm";
const swatch = "size-8 shrink-0 cursor-pointer rounded-[var(--radius-badge)] border border-border bg-transparent p-0.5";

/** Checkboxes of the active members inside a disclosure (name="memberIds"). */
function MemberChoice({ id, label, members, chosen }: { id: string; label: string; members: MemberOption[]; chosen: string[] }) {
  const t = useT(MESSAGES);
  const names = members.filter((m) => chosen.includes(m.id)).map((m) => m.name);
  return (
    <details className="basis-full">
      <summary className="cursor-pointer rounded-[var(--radius-badge)] px-1 text-xs text-secondary hover:text-text">
        {t.groups.members(names.length)}
        {names.length ? `: ${names.slice(0, 4).join(", ")}${names.length > 4 ? " …" : ""}` : ""}
      </summary>
      <fieldset className="mt-2 grid max-h-64 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
        <legend className="sr-only">{label}</legend>
        {members.map((m) => (
          <label key={m.id} htmlFor={`${id}-${m.id}`} className="flex items-center gap-2 rounded-[var(--radius-badge)] px-1 py-0.5 text-sm hover:bg-hover">
            <input id={`${id}-${m.id}`} type="checkbox" name="memberIds" value={m.id} defaultChecked={chosen.includes(m.id)} className="size-4 accent-[var(--accent)]" />
            <Avatar user={m} size="sm" />
            <span className="truncate">{m.name}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

function Status({ error, success }: { error?: string; success?: string }) {
  return (
    <span role={error ? "alert" : "status"} className={cn("basis-full text-xs empty:hidden", error ? "text-prio-urgent-ink" : "text-status-done-ink")}>
      {error ?? success ?? ""}
    </span>
  );
}

/** One group: name, color and members edit in place; delete asks first (tasks lose the group). */
export function GroupRowForm({ workspaceId, group, members }: { workspaceId: string; group: GroupWithCount; members: MemberOption[] }) {
  const t = useT(MESSAGES);
  const [state, save, saving] = useActionState<GroupActionState, FormData>(updateGroupAction, {});
  const [removeState, remove, removing] = useActionState<GroupActionState, FormData>(deleteGroupAction, {});
  const id = `group-${group.id}`;
  return (
    <div className="flex flex-wrap items-start gap-2">
      <form action={save} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="groupId" value={group.id} />
        <label htmlFor={`${id}-color`} className="sr-only">{t.groups.color(group.name)}</label>
        <input id={`${id}-color`} name="color" type="color" defaultValue={group.color.toLowerCase()} className={swatch} />
        <label htmlFor={`${id}-name`} className="sr-only">{t.groups.name(group.name)}</label>
        <input id={`${id}-name`} name="name" defaultValue={group.name} maxLength={MAX_GROUP_NAME} required className={field} />
        <span className="w-20 shrink-0 text-xs text-muted tabular-nums">{t.groups.tickets(group.tickets)}</span>
        <Button type="submit" size="sm" disabled={saving}>{t.groups.save}</Button>
        <MemberChoice id={id} label={t.groups.membersOf(group.name)} members={members} chosen={group.memberIds} />
      </form>
      <form
        action={remove}
        onSubmit={(e) => {
          if (!window.confirm(t.groups.removeConfirm(group.name, group.tickets))) e.preventDefault();
        }}
      >
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="groupId" value={group.id} />
        <Button type="submit" size="sm" variant="ghost" disabled={removing} aria-label={t.groups.remove(group.name)}>
          <Close size={14} />
        </Button>
      </form>
      <Status error={state.error ?? removeState.error} success={state.success} />
    </div>
  );
}

/** Read-only row for members. */
export function GroupView({ group, members }: { group: GroupWithCount; members: MemberOption[] }) {
  const t = useT(MESSAGES);
  const names = members.filter((m) => group.memberIds.includes(m.id)).map((m) => m.name);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm">
      <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
      <span className="font-medium">{group.name}</span>
      <span className="flex-1 text-xs text-muted">{names.length ? names.join(", ") : t.groups.noMembers}</span>
      <span className="text-xs text-muted tabular-nums">{t.groups.tickets(group.tickets)}</span>
    </div>
  );
}

/** `index`: number of existing groups – the color suggestion walks through the palette. */
export function NewGroupForm({ workspaceId, index, members }: { workspaceId: string; index: number; members: MemberOption[] }) {
  const t = useT(MESSAGES);
  const [state, action, pending] = useActionState<GroupActionState, FormData>(createGroupAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" key={state.success ?? "new"}>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <label htmlFor="new-group-color" className="sr-only">{t.groups.newColor}</label>
      <input id="new-group-color" name="color" type="color" defaultValue={COLORS[index % COLORS.length]!.toLowerCase()} className={swatch} />
      <label htmlFor="new-group-name" className="sr-only">{t.groups.newName}</label>
      <input id="new-group-name" name="name" required maxLength={MAX_GROUP_NAME} placeholder={t.groups.newName} className={field} />
      <Button type="submit" size="sm" variant="primary" disabled={pending}>{t.groups.add}</Button>
      <MemberChoice id="new-group" label={t.groups.membersOf(t.groups.newTitle)} members={members} chosen={[]} />
      <Status error={state.error} success={state.success} />
    </form>
  );
}
