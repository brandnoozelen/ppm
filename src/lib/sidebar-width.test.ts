import { describe, expect, it } from "vitest";
import { clampSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from "./sidebar-width";

describe("clampSidebarWidth", () => {
  it("keeps the width within the limits", () => {
    expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN);
    expect(clampSidebarWidth(5000)).toBe(SIDEBAR_MAX);
    expect(clampSidebarWidth(321.6)).toBe(322);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT);
  });
  it("leaves 480 px for the page", () => {
    expect(clampSidebarWidth(500, 900)).toBe(420);
    expect(clampSidebarWidth(500, 500)).toBe(SIDEBAR_MIN);
  });
});
