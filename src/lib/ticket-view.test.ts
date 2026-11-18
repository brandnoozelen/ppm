import { describe, expect, it } from "vitest";
import { clampPanelWidth, isTicketView, PANEL_DEFAULT, PANEL_MAX, PANEL_MIN } from "./ticket-view";

describe("ticket view", () => {
  it("knows the two views", () => {
    expect(isTicketView("modal")).toBe(true);
    expect(isTicketView("panel")).toBe(true);
    expect(isTicketView("drawer")).toBe(false);
  });
  it("keeps the panel width within the limits and the viewport", () => {
    expect(clampPanelWidth(100)).toBe(PANEL_MIN);
    expect(clampPanelWidth(5000)).toBe(PANEL_MAX);
    expect(clampPanelWidth(900, 1000)).toBe(680);
    expect(clampPanelWidth(900, 500)).toBe(PANEL_MIN);
    expect(clampPanelWidth(Number.NaN)).toBe(PANEL_DEFAULT);
  });
});
