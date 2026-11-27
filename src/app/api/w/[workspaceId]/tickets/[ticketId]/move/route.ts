import { revalidatePath } from "next/cache";
import { z } from "zod";
import { moveTicketToProject, TicketError } from "@/db/queries/tickets";
import { json, jsonError, readJson, requireApiMember, requireSameOrigin } from "@/lib/api";
import { getT } from "@/lib/i18n/server";

type Ctx = { params: Promise<{ workspaceId: string; ticketId: string }> };

const body = z.object({ projectId: z.uuid(), listId: z.uuid().nullable().optional() });

/** "…" → In anderen Space verschieben (Sprint 11d). Body: { projectId, listId? }. */
export async function POST(request: Request, { params }: Ctx) {
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId, ticketId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  const t = await getT();
  if (!z.uuid().safeParse(ticketId).success) return jsonError(404, "not_found", t.tickets.errors.not_found);
  const input = body.safeParse(await readJson(request));
  if (!input.success) return jsonError(400, "invalid_input", t.common.invalidInput);
  try {
    const row = await moveTicketToProject({ userId: r.ctx.user.id, workspaceId: r.ctx.workspace.id }, ticketId, input.data.projectId, input.data.listId ?? null);
    revalidatePath(`/${r.ctx.workspace.slug}`, "layout");
    return json(row);
  } catch (e) {
    if (e instanceof TicketError) return jsonError(e.code === "not_found" ? 404 : 422, e.code, t.tickets.errors[e.code]);
    throw e;
  }
}
