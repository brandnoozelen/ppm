import { shiftTimingFollowers, TicketError } from "@/db/queries/tickets";
import { json, jsonError, readJson, requireApiMember, requireSameOrigin } from "@/lib/api";
import { dueDateSchema } from "@/lib/validation/ticket";

type Ctx = { params: Promise<{ workspaceId: string; ticketId: string }> };

/** "Mitverschieben" (ADR 022): tasks hanging on this key date follow its new due date. Body: { from: "YYYY-MM-DD" }. */
export async function POST(request: Request, { params }: Ctx) {
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId, ticketId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  if (!/^[0-9a-f-]{36}$/i.test(ticketId)) return jsonError(404, "not_found", "Nicht gefunden.");
  const from = dueDateSchema.safeParse((await readJson(request) as { from?: unknown } | null)?.from);
  if (!from.success || !from.data) return jsonError(400, "invalid_input", "Ungültiges Datum.");
  try {
    return json({ moved: await shiftTimingFollowers({ userId: r.ctx.user.id, workspaceId: r.ctx.workspace.id }, ticketId, from.data) });
  } catch (e) {
    if (e instanceof TicketError) return jsonError(404, "not_found", "Nicht gefunden.");
    throw e;
  }
}
