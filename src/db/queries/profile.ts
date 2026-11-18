import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema";
import { discard, freeDiskBytes, placeAvatar, receive, removeAvatar, sweepAvatars } from "@/lib/file-store";
import { isPreviewable } from "@/lib/file-types";
import { sniffImage } from "@/lib/image-sniff";
import { MAX_AVATAR_BYTES, MIN_FREE_DISK_BYTES } from "@/lib/limits";
import { randomUUID } from "node:crypto";

// Profile picture (ADR 013): an image in the file store, user.image points at /api/avatars/<key>.

export class AvatarError extends Error {
  constructor(public readonly code: "too_large" | "invalid_image" | "disk_full") {
    super(code);
  }
}

const AVATAR_URL = /^\/api\/avatars\/([0-9a-f-]{36})$/i;
export const avatarUrl = (key: string) => `/api/avatars/${key}`;
/** Key of a stored picture from user.image, or null (no picture or an outside URL). */
export const avatarKeyOf = (image: string | null | undefined) => (image ? (AVATAR_URL.exec(image)?.[1] ?? null) : null);

/** Receives and checks a picture; returns its URL. The caller saves it on the user (session cookie). */
export async function storeAvatar(source: ReadableStream<Uint8Array> | Uint8Array): Promise<string> {
  if ((await freeDiskBytes()) < MIN_FREE_DISK_BYTES) throw new AvatarError("disk_full");
  const received = await receive(source, MAX_AVATAR_BYTES);
  if (received === "too_large") throw new AvatarError("too_large");
  if (received === "empty") throw new AvatarError("invalid_image");
  const image = sniffImage(received.head);
  if (!image || !isPreviewable(image.mime)) {
    await discard(received);
    throw new AvatarError("invalid_image");
  }
  const key = randomUUID();
  await placeAvatar(received, key);
  return avatarUrl(key);
}

/** Removes the previous picture file once the user points elsewhere. */
export async function dropAvatarFile(previousImage: string | null | undefined): Promise<void> {
  const key = avatarKeyOf(previousImage);
  if (key) await removeAvatar(key).catch((e: unknown) => console.error("avatar: remove failed", e instanceof Error ? e.message : e));
}

/** Whether some user currently shows this picture (served and re-assignable only then / never). */
export async function avatarOwnerExists(key: string): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.image, avatarUrl(key))).limit(1);
  return Boolean(row);
}

/** Pictures uploaded but never saved (the upload and the save are two steps). */
export async function sweepAvatarFiles(): Promise<number> {
  return sweepAvatars(async (keys) => {
    const rows = await db.select({ image: user.image }).from(user).where(inArray(user.image, keys.map(avatarUrl)));
    return new Set(rows.map((r) => avatarKeyOf(r.image)).filter((k): k is string => Boolean(k)));
  });
}
