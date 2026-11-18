import { headers } from "next/headers";
import { avatarOwnerExists } from "@/db/queries/profile";
import { jsonError } from "@/lib/api";
import { auth } from "@/lib/auth";
import { openAvatar } from "@/lib/file-store";
import { sniffImage } from "@/lib/image-sniff";

type Ctx = { params: Promise<{ key: string }> };

/** Profile pictures for signed-in people (random keys; never changes for a key – long private cache). */
export async function GET(_: Request, { params }: Ctx) {
  const { key } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return jsonError(401, "unauthorized", "Nicht angemeldet.");
  if (!/^[0-9a-f-]{36}$/i.test(key) || !(await avatarOwnerExists(key))) return jsonError(404, "not_found", "Nicht gefunden.");
  const file = await openAvatar(key);
  if (!file) return jsonError(404, "not_found", "Nicht gefunden.");
  const bytes = new Uint8Array(await new Response(file.stream).arrayBuffer());
  const image = sniffImage(bytes.subarray(0, 256 * 1024));
  if (!image) return jsonError(404, "not_found", "Nicht gefunden.");
  return new Response(bytes, {
    headers: {
      "Content-Type": image.mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
