"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createGroup, deleteGroup, GroupError, listGroups, updateGroup } from "@/db/queries/groups";
import { diff, logChange } from "@/db/queries/change-log";
import { requireRole } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { groupSchema } from "@/lib/validation/ticket";

// Person groups (ADR 024). Admins only: a group decides whose "Meine Aufgaben" a task reaches.

export type GroupActionState = { error?: string; success?: string };

const ref = z.object({ workspaceId: z.uuid(), groupId: z.uuid() });

async function message(e: unknown): Promise<GroupActionState> {
  const t = await getT();
  if (e instanceof GroupError) {
    const texts = { name_taken: t.groups.nameTaken, not_found: t.groups.notFound, too_many: t.groups.tooMany, invalid_member: t.groups.invalidMember } as const;
    return { error: texts[e.code] };
  }
  throw e;
}

function readGroup(formData: FormData) {
  return groupSchema.safeParse({
    name: formData.get("name") ?? "",
    color: String(formData.get("color") ?? "").toUpperCase(),
    memberIds: formData.getAll("memberIds").map(String),
  });
}

export async function createGroupAction(_: GroupActionState, formData: FormData): Promise<GroupActionState> {
  const t = await getT();
  const ids = z.object({ workspaceId: z.uuid() }).safeParse({ workspaceId: formData.get("workspaceId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  const data = readGroup(formData);
  if (!data.success) return { error: t.validation(data.error.issues[0]?.message ?? t.common.invalidInput) };
  try {
    const group = await createGroup(ctx.workspace.id, data.data);
    await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "team", subject: group.name, type: "created" });
    revalidatePath(`/${ctx.workspace.slug}`, "layout");
    return { success: t.groups.created(group.name) };
  } catch (e) {
    return message(e);
  }
}

export async function updateGroupAction(_: GroupActionState, formData: FormData): Promise<GroupActionState> {
  const t = await getT();
  const ids = ref.safeParse({ workspaceId: formData.get("workspaceId"), groupId: formData.get("groupId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  const data = readGroup(formData);
  if (!data.success) return { error: t.validation(data.error.issues[0]?.message ?? t.common.invalidInput) };
  const before = (await listGroups(ctx.workspace.id)).find((g) => g.id === ids.data.groupId);
  try {
    await updateGroup(ctx.workspace.id, ids.data.groupId, data.data);
  } catch (e) {
    return message(e);
  }
  const changed = before ? diff(before, data.data, ["name", "color"]) : {};
  const membersChanged = before ? before.memberIds.length !== data.data.memberIds.length || before.memberIds.some((id) => !data.data.memberIds.includes(id)) : false;
  if (Object.keys(changed).length || membersChanged) {
    await logChange({
      workspaceId: ctx.workspace.id,
      actorId: ctx.user.id,
      entity: "team",
      subject: data.data.name,
      type: "updated",
      payload: { changes: { ...changed, ...(membersChanged && before ? { members: { from: before.memberIds.length, to: data.data.memberIds.length } } : {}) } },
    });
  }
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return { success: t.groups.saved };
}

export async function deleteGroupAction(_: GroupActionState, formData: FormData): Promise<GroupActionState> {
  const t = await getT();
  const ids = ref.safeParse({ workspaceId: formData.get("workspaceId"), groupId: formData.get("groupId") });
  if (!ids.success) return { error: t.common.invalidInput };
  const ctx = await requireRole({ workspaceId: ids.data.workspaceId }, "admin");
  const before = (await listGroups(ctx.workspace.id)).find((g) => g.id === ids.data.groupId);
  try {
    await deleteGroup(ctx.workspace.id, ids.data.groupId);
  } catch (e) {
    return message(e);
  }
  if (before) await logChange({ workspaceId: ctx.workspace.id, actorId: ctx.user.id, entity: "team", subject: before.name, type: "deleted" });
  revalidatePath(`/${ctx.workspace.slug}`, "layout");
  return {};
}
