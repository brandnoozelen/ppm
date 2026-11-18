import { createAttachment, PartError } from "@/db/queries/ticket-parts";
import { json, jsonError, requireApiMember, requireSameOrigin, tooManyRequests } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/server";
import { MAX_FILE_BYTES } from "@/lib/limits";

const UPLOADS_PER_MINUTE = 30;

type Ctx = { params: Promise<{ workspaceId: string; ticketId: string }> };

/**
 * Upload one file as the raw request body (ADR 012); the name comes URL-encoded in X-File-Name.
 * The body is streamed to disk with the size limit, the type decided by bytes and extension.
 */
export async function POST(request: Request, { params }: Ctx) {
  const t = await getT();
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId, ticketId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  if (!/^[0-9a-f-]{36}$/i.test(ticketId)) return jsonError(404, "not_found", "Nicht gefunden.");

  const limited = tooManyRequests(rateLimit(`upload:${r.ctx.user.id}`, UPLOADS_PER_MINUTE, 60_000));
  if (limited) return limited;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) return jsonError(413, "too_large", t.parts.errors.too_large);

  let fileName = "";
  try {
    fileName = decodeURIComponent(request.headers.get("x-file-name") ?? "");
  } catch {
    fileName = "";
  }
  if (!fileName || !request.body) return jsonError(400, "type_not_allowed", t.parts.errors.type_not_allowed);

  try {
    const row = await createAttachment({ userId: r.ctx.user.id, workspaceId: r.ctx.workspace.id }, ticketId, { stream: request.body, fileName });
    return json(row);
  } catch (e) {
    if (e instanceof PartError) {
      const status = { not_found: 404, too_large: 413, invalid_image: 415, type_not_allowed: 415, disk_full: 507 }[e.code as string] ?? 422;
      return jsonError(status, e.code, t.parts.errors[e.code]);
    }
    throw e;
  }
}
