import { describe, expect, it } from "vitest";
import { isQuiet, localMinutes } from "./notification-prefs";

// 2026-11-18 is winter time: Berlin = UTC+1.
const at = (utc: string) => new Date(`2026-11-18T${utc}:00Z`);

describe("quiet time", () => {
  it("reads the local time of the person's zone", () => {
    expect(localMinutes(at("21:30"), "Europe/Berlin")).toBe(22 * 60 + 30);
    expect(localMinutes(at("21:30"), "Not/AZone")).toBe(22 * 60 + 30);
  });
  it("handles windows over midnight and within a day", () => {
    expect(isQuiet(at("21:30"), "22:00", "07:00", "Europe/Berlin")).toBe(true); // 22:30
    expect(isQuiet(at("05:30"), "22:00", "07:00", "Europe/Berlin")).toBe(true); // 06:30
    expect(isQuiet(at("06:30"), "22:00", "07:00", "Europe/Berlin")).toBe(false); // 07:30
    expect(isQuiet(at("11:00"), "12:00", "13:00", "Europe/Berlin")).toBe(true); // 12:00
    expect(isQuiet(at("12:00"), "12:00", "13:00", "Europe/Berlin")).toBe(false); // 13:00
  });
  it("is off without a window or with start = end", () => {
    expect(isQuiet(at("21:30"), null, null, "Europe/Berlin")).toBe(false);
    expect(isQuiet(at("21:30"), "08:00", "08:00", "Europe/Berlin")).toBe(false);
  });
});
