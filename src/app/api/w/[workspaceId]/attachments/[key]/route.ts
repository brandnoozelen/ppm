import { getAttachmentFile } from "@/db/queries/ticket-parts";
import { jsonError, requireApiMember } from "@/lib/api";
import { isPreviewable } from "@/lib/file-types";

type Ctx = { params: Promise<{ workspaceId: string; key: string }> };

/**
 * Serves an attachment to members only (ADR 012). Byte-checked images inline, everything else as a
 * download – never rendered by the browser (nosniff, sandbox). Content never changes for a key.
 */
export async function GET(request: Request, { params }: Ctx) {
  const { workspaceId, key } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  if (!/^[0-9a-f-]{36}$/i.test(key)) return jsonError(404, "not_found", "Nicht gefunden.");
  const file = await getAttachmentFile(r.ctx.workspace.id, key, r.ctx.user.id);
  if (!file) return jsonError(404, "not_found", "Nicht gefunden.");
  const inline = isPreviewable(file.mime) && new URL(request.url).searchParams.get("download") !== "1";
  const headers = {
    "Content-Type": inline ? file.mime : (file.mime || "application/octet-stream"),
    "Content-Length": String(file.data ? file.data.byteLength : file.size),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  return new Response(file.data ? new Uint8Array(file.data) : file.stream, { headers });
}
