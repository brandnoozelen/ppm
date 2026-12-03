// How a ticket opens (per person, user_pref): "modal" = big centered window (default, like ClickUp),
// "panel" = docked on the right, the list stays usable, width adjustable. Pure, shared by server and UI.

export const TICKET_VIEWS = ["modal", "panel"] as const;
export type TicketView = (typeof TICKET_VIEWS)[number];
export const DEFAULT_TICKET_VIEW: TicketView = "modal";
export const isTicketView = (v: unknown): v is TicketView => typeof v === "string" && (TICKET_VIEWS as readonly string[]).includes(v);

/** Docked panel width in px (user_pref.ticket_panel_width, DB check uses the same numbers). */
export const PANEL_MIN = 360;
export const PANEL_MAX = 1200;
export const PANEL_DEFAULT = 560;
/** Arrow keys on the resize handle move by this many px. */
export const PANEL_STEP = 40;

/**
 * Right column (comments, activity, files) of the big task window, in px (user_pref.ticket_side_width,
 * DB check uses the same numbers). Adjustable by dragging the line between the columns.
 */
export const SIDE_MIN = 300;
export const SIDE_MAX = 900;
export const SIDE_DEFAULT = 420;
/** The task content on the left keeps at least this much room. */
export const SIDE_LEFT_MIN = 420;

/** Right column width within the limits, leaving SIDE_LEFT_MIN for the content of a window `total` px wide. */
export function clampSideWidth(width: number, total = Number.POSITIVE_INFINITY): number {
  const max = Math.min(SIDE_MAX, Math.max(SIDE_MIN, total - SIDE_LEFT_MIN));
  return Math.round(Math.min(max, Math.max(SIDE_MIN, Number.isFinite(width) ? width : SIDE_DEFAULT)));
}

/** Width within the limits and leaving at least 320 px of the page visible. */
export function clampPanelWidth(width: number, viewport = Number.POSITIVE_INFINITY): number {
  const max = Math.min(PANEL_MAX, Math.max(PANEL_MIN, viewport - 320));
  return Math.round(Math.min(max, Math.max(PANEL_MIN, Number.isFinite(width) ? width : PANEL_DEFAULT)));
}
