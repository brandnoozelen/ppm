// Which files may be attached and how they are served (ADR 012). Pure: shared by server and UI.
// Images are recognised by their bytes and shown as a preview; everything else is decided by an
// allow-list of extensions and always served as a download – the declared MIME type is never used.

import { sniffImage, type SniffedImage } from "./image-sniff";

export type FileKind = "image" | "pdf" | "doc" | "sheet" | "slides" | "text" | "archive" | "video" | "audio" | "design" | "mail";

/** Extension → stored Content-Type and the kind for the icon. Lower-case, without dot. */
const TYPES: Record<string, { mime: string; kind: FileKind }> = {
  pdf: { mime: "application/pdf", kind: "pdf" },
  doc: { mime: "application/msword", kind: "doc" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "doc" },
  odt: { mime: "application/vnd.oasis.opendocument.text", kind: "doc" },
  rtf: { mime: "application/rtf", kind: "doc" },
  pages: { mime: "application/vnd.apple.pages", kind: "doc" },
  xls: { mime: "application/vnd.ms-excel", kind: "sheet" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "sheet" },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", kind: "sheet" },
  csv: { mime: "text/csv", kind: "sheet" },
  numbers: { mime: "application/vnd.apple.numbers", kind: "sheet" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "slides" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "slides" },
  odp: { mime: "application/vnd.oasis.opendocument.presentation", kind: "slides" },
  key: { mime: "application/vnd.apple.keynote", kind: "slides" },
  txt: { mime: "text/plain", kind: "text" },
  md: { mime: "text/markdown", kind: "text" },
  json: { mime: "application/json", kind: "text" },
  xml: { mime: "application/xml", kind: "text" },
  html: { mime: "text/html", kind: "text" },
  htm: { mime: "text/html", kind: "text" },
  ics: { mime: "text/calendar", kind: "text" },
  vcf: { mime: "text/vcard", kind: "text" },
  zip: { mime: "application/zip", kind: "archive" },
  "7z": { mime: "application/x-7z-compressed", kind: "archive" },
  rar: { mime: "application/vnd.rar", kind: "archive" },
  gz: { mime: "application/gzip", kind: "archive" },
  mp4: { mime: "video/mp4", kind: "video" },
  m4v: { mime: "video/x-m4v", kind: "video" },
  mov: { mime: "video/quicktime", kind: "video" },
  webm: { mime: "video/webm", kind: "video" },
  avi: { mime: "video/x-msvideo", kind: "video" },
  mp3: { mime: "audio/mpeg", kind: "audio" },
  m4a: { mime: "audio/mp4", kind: "audio" },
  wav: { mime: "audio/wav", kind: "audio" },
  aac: { mime: "audio/aac", kind: "audio" },
  ogg: { mime: "audio/ogg", kind: "audio" },
  // Images that are not previewed (no byte check): kept and offered as download.
  png: { mime: "image/png", kind: "image" },
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
  heic: { mime: "image/heic", kind: "image" },
  tif: { mime: "image/tiff", kind: "image" },
  tiff: { mime: "image/tiff", kind: "image" },
  bmp: { mime: "image/bmp", kind: "image" },
  svg: { mime: "image/svg+xml", kind: "image" },
  psd: { mime: "image/vnd.adobe.photoshop", kind: "design" },
  ai: { mime: "application/postscript", kind: "design" },
  eps: { mime: "application/postscript", kind: "design" },
  indd: { mime: "application/x-indesign", kind: "design" },
  sketch: { mime: "application/octet-stream", kind: "design" },
  fig: { mime: "application/octet-stream", kind: "design" },
  eml: { mime: "message/rfc822", kind: "mail" },
  msg: { mime: "application/vnd.ms-outlook", kind: "mail" },
};

/** Extensions shown on the upload button (accept attribute). */
export const ACCEPTED_EXTENSIONS = Object.keys(TYPES).map((e) => `.${e}`);

/** Raster images with these extensions must really be images (fakes are rejected). */
const CHECKED_IMAGES = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

export function extensionOf(fileName: string): string {
  const m = /\.([a-z0-9]{1,10})$/i.exec(fileName.trim());
  return m ? m[1]!.toLowerCase() : "";
}

export function kindOf(mime: string, fileName: string): FileKind {
  if (mime.startsWith("image/")) return "image";
  return TYPES[extensionOf(fileName)]?.kind ?? "doc";
}

/** Only byte-checked raster images are shown inline; everything else is a download. */
export const isPreviewable = (mime: string) => ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime);

/** Programs and scripts are refused whatever their name claims. */
export function looksExecutable(head: Uint8Array): boolean {
  const at = (...sig: number[]) => sig.every((v, i) => head[i] === v);
  return (
    at(0x4d, 0x5a) || // MZ: Windows .exe/.dll
    at(0x7f, 0x45, 0x4c, 0x46) || // ELF
    at(0xfe, 0xed, 0xfa, 0xce) ||
    at(0xfe, 0xed, 0xfa, 0xcf) ||
    at(0xce, 0xfa, 0xed, 0xfe) ||
    at(0xcf, 0xfa, 0xed, 0xfe) || // Mach-O
    at(0x23, 0x21) // "#!" shell script
  );
}

export type Classified = { ok: true; mime: string; image: SniffedImage | null } | { ok: false; code: "type_not_allowed" | "invalid_image" };

/**
 * Decides on a file from its name and first bytes (`head`, at least the first 64 KB if the file is
 * that big). Raster images get size and a preview, other allowed types the MIME of their extension.
 */
export function classifyFile(fileName: string, head: Uint8Array): Classified {
  if (looksExecutable(head)) return { ok: false, code: "type_not_allowed" };
  const ext = extensionOf(fileName);
  const image = sniffImage(head);
  if (image) return { ok: true, mime: image.mime, image };
  if (CHECKED_IMAGES.has(ext)) return { ok: false, code: "invalid_image" };
  const type = TYPES[ext];
  if (!type) return { ok: false, code: "type_not_allowed" };
  return { ok: true, mime: type.mime, image: null };
}

/** "1,2 MB" style size for the UI. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`;
}
