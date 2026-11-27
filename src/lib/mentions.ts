// Mentions while typing (feedback 2026-11-27): the composer shows "@Name"; stored is the token
// "@[Name](userId)" that markdown.ts renders and mentionedUserIds() reads. Pure and client-safe.

export type MentionMap = ReadonlyMap<string, string>; // name → user id

const TOKEN = /@\[([^\]\n]{1,100})\]\(([A-Za-z0-9_-]{1,100})\)/g;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Stored text → what the composer shows, plus the names it contains. */
export function decodeMentions(stored: string): { text: string; mentions: Map<string, string> } {
  const mentions = new Map<string, string>();
  const text = stored.replace(TOKEN, (_, name: string, id: string) => {
    mentions.set(name, id);
    return `@${name}`;
  });
  return { text, mentions };
}

/**
 * Composer text → stored text: every "@Name" of a picked person becomes a token. Longer names first
 * ("@Len Messerschmidt" before "@Len"); a name only counts with no letter or digit right before the @ or after the name.
 */
export function encodeMentions(text: string, mentions: MentionMap): string {
  const names = [...mentions.keys()].filter((n) => n.length > 0).sort((a, b) => b.length - a.length);
  if (names.length === 0) return text;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])@(${names.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return text.replace(pattern, (whole, name: string) => {
    const id = mentions.get(name);
    return id ? `@[${name}](${id})` : whole;
  });
}
