import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, stat, statfs, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";

// Attachment files on disk (ADR 012): <FILES_DIR>/<workspaceId>/<key>. Uploads are streamed into
// <FILES_DIR>/.incoming/ with a byte limit and only moved into place once the database row exists.
// Files never change after that (the key is random), so a plain rsync is a complete backup.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Bytes kept from the start of an upload for type detection (JPEG headers can follow EXIF data). */
const HEAD_BYTES = 256 * 1024;

export function filesDir(): string {
  return path.resolve(env.FILES_DIR);
}

function finalPath(workspaceId: string, key: string): string {
  if (!UUID.test(workspaceId) || !UUID.test(key)) throw new Error("file_store: invalid id");
  return path.join(filesDir(), workspaceId.toLowerCase(), key.toLowerCase());
}

export async function freeDiskBytes(): Promise<number> {
  await mkdir(filesDir(), { recursive: true });
  const s = await statfs(filesDir());
  return s.bavail * s.bsize;
}

export type Incoming = { tmpPath: string; bytes: number; head: Uint8Array };

/**
 * Streams an upload into the incoming folder. Resolves "too_large" (and removes the partial file)
 * as soon as more than `maxBytes` arrive – also without Content-Length.
 */
export async function receive(source: ReadableStream<Uint8Array> | Uint8Array, maxBytes: number): Promise<Incoming | "too_large" | "empty"> {
  const dir = path.join(filesDir(), ".incoming");
  await mkdir(dir, { recursive: true });
  const tmpPath = path.join(dir, randomUUID());
  const out = createWriteStream(tmpPath, { flags: "wx", mode: 0o640 });
  const headParts: Uint8Array[] = [];
  let headSize = 0;
  let bytes = 0;
  const write = (chunk: Uint8Array) =>
    new Promise<void>((resolve, reject) => out.write(chunk, (e) => (e ? reject(e) : resolve())));
  const close = () => new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
  try {
    const chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array> =
      source instanceof Uint8Array ? [source] : (Readable.fromWeb(source as import("node:stream/web").ReadableStream<Uint8Array>) as AsyncIterable<Uint8Array>);
    for await (const chunk of chunks) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        await close();
        await unlink(tmpPath).catch(() => {});
        return "too_large";
      }
      if (headSize < HEAD_BYTES) {
        const part = chunk.subarray(0, HEAD_BYTES - headSize);
        headParts.push(part);
        headSize += part.byteLength;
      }
      await write(chunk);
    }
    await close();
  } catch (e) {
    out.destroy();
    await unlink(tmpPath).catch(() => {});
    throw e;
  }
  if (bytes === 0) {
    await unlink(tmpPath).catch(() => {});
    return "empty";
  }
  const head = new Uint8Array(headSize);
  let offset = 0;
  for (const p of headParts) {
    head.set(p, offset);
    offset += p.byteLength;
  }
  return { tmpPath, bytes, head };
}

/** Moves a received file to its final place. */
export async function place(incoming: Incoming, workspaceId: string, key: string): Promise<void> {
  const target = finalPath(workspaceId, key);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(incoming.tmpPath, target);
}

export async function discard(incoming: Incoming): Promise<void> {
  await unlink(incoming.tmpPath).catch(() => {});
}

export async function removeFile(workspaceId: string, key: string): Promise<void> {
  await unlink(finalPath(workspaceId, key)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}

/** The stored file as a web stream, or null when it is missing. */
export async function openFile(workspaceId: string, key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  const file = finalPath(workspaceId, key);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return null;
  return { stream: Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>, size: info.size };
}

// Profile pictures: <FILES_DIR>/avatars/<key> (key random, referenced by user.image).

function avatarPath(key: string): string {
  if (!UUID.test(key)) throw new Error("file_store: invalid id");
  return path.join(filesDir(), "avatars", key.toLowerCase());
}

export async function placeAvatar(incoming: Incoming, key: string): Promise<void> {
  const target = avatarPath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(incoming.tmpPath, target);
}

export async function removeAvatar(key: string): Promise<void> {
  await unlink(avatarPath(key)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}

export async function avatarFileExists(avatarKey: string): Promise<boolean> {
  return Boolean((await stat(avatarPath(avatarKey)).catch(() => null))?.isFile());
}

/** Pictures nobody uses (uploaded but never saved), older than `graceMs`. */
export async function sweepAvatars(used: (keys: string[]) => Promise<Set<string>>, graceMs = 60 * 60_000): Promise<number> {
  const dir = path.join(filesDir(), "avatars");
  const keys = (await readdir(dir).catch(() => [] as string[])).filter((n) => UUID.test(n));
  if (keys.length === 0) return 0;
  const alive = await used(keys);
  const cutoff = Date.now() - graceMs;
  let removed = 0;
  for (const k of keys) {
    if (alive.has(k)) continue;
    const p = path.join(dir, k);
    if (((await stat(p).catch(() => null))?.mtimeMs ?? Infinity) < cutoff) removed += await unlink(p).then(() => 1, () => 0);
  }
  return removed;
}

export async function openAvatar(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  const file = avatarPath(key);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return null;
  return { stream: Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>, size: info.size };
}

/**
 * Removes files without a database row (attachments of deleted tickets, projects or workspaces –
 * those rows go by cascade) and incoming leftovers. Only files older than `graceMs`, so an upload
 * that is just being committed is never touched. `known` answers which keys still exist.
 */
export async function sweepOrphans(known: (workspaceId: string, keys: string[]) => Promise<Set<string>>, graceMs = 60 * 60_000): Promise<number> {
  const root = filesDir();
  const cutoff = Date.now() - graceMs;
  let removed = 0;
  const old = async (p: string) => ((await stat(p).catch(() => null))?.mtimeMs ?? Infinity) < cutoff;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const names = await readdir(dir).catch(() => [] as string[]);
    if (entry.name === ".incoming") {
      for (const n of names) if (await old(path.join(dir, n))) removed += await unlink(path.join(dir, n)).then(() => 1, () => 0);
      continue;
    }
    if (!UUID.test(entry.name)) continue;
    const keys = names.filter((n) => UUID.test(n));
    if (keys.length === 0) continue;
    const alive = await known(entry.name, keys);
    for (const k of keys) {
      if (alive.has(k)) continue;
      const p = path.join(dir, k);
      if (await old(p)) removed += await unlink(p).then(() => 1, () => 0);
    }
  }
  return removed;
}
