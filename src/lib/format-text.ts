// Formatting toolbar for descriptions and comments (feedback 2026-11-27, Sprint 11d): puts light
// Markdown (src/lib/markdown.ts) around the selection of a plain textarea – no rich-text editor
// (KONZEPT rule 4). Pure and unit-tested; a second click on the same button removes the format.

export const FORMATS = ["bold", "italic", "underline", "strike", "code", "heading", "ul", "ol", "link"] as const;
export type Format = (typeof FORMATS)[number];

export type Edit = { value: string; start: number; end: number };

const WRAP: Partial<Record<Format, string>> = { bold: "**", italic: "*", underline: "++", strike: "~~", code: "`" };
const PREFIX: Partial<Record<Format, string>> = { heading: "## ", ul: "- " };

export function applyFormat(value: string, start: number, end: number, format: Format): Edit {
  const marker = WRAP[format];
  if (marker) return wrap(value, start, end, marker);
  if (format === "link") {
    const text = value.slice(start, end) || "Link";
    const url = "https://";
    const next = `${value.slice(0, start)}[${text}](${url})${value.slice(end)}`;
    // The address is selected, ready to be typed over.
    const urlStart = start + text.length + 3;
    return { value: next, start: urlStart, end: urlStart + url.length };
  }
  return prefixLines(value, start, end, format);
}

function wrap(value: string, start: number, end: number, marker: string): Edit {
  const n = marker.length;
  const before = value.slice(start - n, start);
  const after = value.slice(end, end + n);
  // Already formatted around the selection: remove the markers. "*" must not unwrap "**…**".
  const isBoldStar = marker === "*" && value.slice(start - 2, start) === "**" && value.slice(end, end + 2) === "**" && value.slice(start - 3, start) !== "***";
  if (before === marker && after === marker && !isBoldStar) {
    return { value: value.slice(0, start - n) + value.slice(start, end) + value.slice(end + n), start: start - n, end: end - n };
  }
  const selected = value.slice(start, end);
  // Keep spaces at the edges outside the markers ("**fett** " instead of "**fett **").
  const lead = selected.match(/^\s*/)![0].length;
  const trail = selected.length - lead > 0 ? selected.match(/\s*$/)![0].length : 0;
  const s = start + lead;
  const e = end - trail;
  const next = value.slice(0, s) + marker + value.slice(s, e) + marker + value.slice(e);
  return { value: next, start: s + n, end: e + n };
}

function prefixLines(value: string, start: number, end: number, format: Format): Edit {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", Math.max(end - (end > start && value[end - 1] === "\n" ? 1 : 0), start));
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const pattern = format === "ol" ? /^\d+[.)] / : format === "heading" ? /^#{1,3} / : /^[-*] /;
  const all = lines.every((l) => pattern.test(l));
  const out = all ? lines.map((l) => l.replace(pattern, "")) : lines.map((l, i) => (format === "ol" ? `${i + 1}. ` : PREFIX[format]!) + l.replace(pattern, ""));
  const block = out.join("\n");
  const next = value.slice(0, lineStart) + block + value.slice(lineEnd);
  // One empty line: the caret goes after the new prefix.
  if (start === end && lines.length === 1) {
    const caret = lineStart + block.length - lines[0]!.replace(pattern, "").length + (start - lineStart - (lines[0]!.match(pattern)?.[0].length ?? 0));
    const pos = Math.max(lineStart, Math.min(caret, lineStart + block.length));
    return { value: next, start: pos, end: pos };
  }
  return { value: next, start: lineStart, end: lineStart + block.length };
}

/** Ctrl/⌘ + B, I, U in a text field. */
export function formatForKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): Format | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return null;
  return ({ b: "bold", i: "italic", u: "underline" } as const)[e.key.toLowerCase() as "b" | "i" | "u"] ?? null;
}
