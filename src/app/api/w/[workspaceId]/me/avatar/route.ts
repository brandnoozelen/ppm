import { AvatarError, storeAvatar } from "@/db/queries/profile";
import { json, jsonError, requireApiMember, requireSameOrigin, tooManyRequests } from "@/lib/api";
import { getT } from "@/lib/i18n/server";
import { MAX_AVATAR_BYTES } from "@/lib/limits";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ workspaceId: string }> };

/**
 * Receives a profile picture as the raw body and returns its URL. Saving it on the user happens in
 * setAvatarAction (a server action, so the session cookie is refreshed at once).
 */
export async function POST(request: Request, { params }: Ctx) {
  const t = await getT();
  const blocked = await requireSameOrigin();
  if (blocked) return blocked;
  const { workspaceId } = await params;
  const r = await requireApiMember(workspaceId);
  if ("error" in r) return r.error;
  const limited = tooManyRequests(rateLimit(`avatar:${r.ctx.user.id}`, 10, 60_000));
  if (limited) return limited;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_AVATAR_BYTES || !request.body) return jsonError(413, "too_large", t.profile.errors.too_large);
  try {
    return json({ url: await storeAvatar(request.body) });
  } catch (e) {
    if (e instanceof AvatarError) return jsonError(e.code === "too_large" ? 413 : e.code === "disk_full" ? 507 : 415, e.code, t.profile.errors[e.code]);
    throw e;
  }
}
