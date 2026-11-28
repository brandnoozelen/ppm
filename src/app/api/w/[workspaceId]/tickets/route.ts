import { jsonError, readJson, requireApiMember, requireSameOrigin } from "@/lib/api";
import { handleBulk, handleBulkDelete, handleBulkDuplicate, handleBulkMerge } from "@/lib/ticket-api-handlers";

type Ctx = { params: Promise<{ workspaceId: string }> };

/** Bulk change of one field for up to 200 tickets. */
export async function PATCH(request: Request, { params }: Ctx) {
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  return handleBulk(r.ctx, await readJson(request));
}

/** Deletes up to 200 tickets. */
export async function DELETE(request: Request, { params }: Ctx) {
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  return handleBulkDelete(r.ctx, await readJson(request));
}

/** Duplicates ({ action: "duplicate", ticketIds }) or merges ({ action: "merge", targetId, ticketIds }) up to 200 tickets. */
export async function POST(request: Request, { params }: Ctx) {
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  const body = (await readJson(request)) as { action?: unknown } | null;
  if (body?.action === "duplicate") return handleBulkDuplicate(r.ctx, body);
  if (body?.action === "merge") return handleBulkMerge(r.ctx, body);
  return jsonError(400, "invalid_input", "Unbekannte Aktion.");
}
