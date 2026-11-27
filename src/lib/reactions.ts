// Emoji on comments (feedback 2026-11-27, Sprint 11e): a fixed, small set as reactions (stored and
// checked in the database) and a slightly larger set to insert into the text. Plain and client-safe.

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "🔥"] as const;
export type Reaction = (typeof REACTIONS)[number];
export const isReaction = (v: unknown): v is Reaction => typeof v === "string" && (REACTIONS as readonly string[]).includes(v);

/** Picker for the comment text (no emoji library – rule 4). */
export const TEXT_EMOJI = [
  "👍", "👎", "👏", "🙏", "💪", "👀", "✅", "❌", "⚠️", "❓", "💡", "📌",
  "🎉", "🚀", "🔥", "⭐", "❤️", "😊", "😂", "😉", "🤔", "😅", "😬", "🙈",
  "📅", "⏰", "📎", "📝", "📦", "🛒", "📣", "☕",
] as const;
