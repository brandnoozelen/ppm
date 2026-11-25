// Width of the sidebar (owner's wish 2026-11-25): dragged at its edge, saved per person and
// workspace in user_pref.sidebar_width. Plain, client-safe.

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 560;
export const SIDEBAR_DEFAULT = 240;
/** Arrow keys on the resize handle move by this many px. */
export const SIDEBAR_STEP = 40;

/** Width within the limits and leaving at least 480 px for the page. */
export function clampSidebarWidth(width: number, viewport = Number.POSITIVE_INFINITY): number {
  const max = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, viewport - 480));
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, Number.isFinite(width) ? width : SIDEBAR_DEFAULT)));
}
