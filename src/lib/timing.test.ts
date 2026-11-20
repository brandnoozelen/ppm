import { describe, expect, it } from "vitest";
import { avoidWeekend, dueFromTiming, namesAnchor, parseTiming, timingDate } from "./timing";

// Key dates of "brandnooz Box Juli 2026" in ClickUp: Magazin Druck Fr 26.06., Packstart Di 07.07., HV Mi 15.07.
describe("parseTiming", () => {
  it("reads the rules the team writes in 'Timing in Worten'", () => {
    expect(parseTiming("2 Tage vor Magazin Druck")).toEqual({ kind: "offset", days: -2, months: 0 });
    expect(parseTiming("1 Tag nach Packstart")).toEqual({ kind: "offset", days: 1, months: 0 });
    expect(parseTiming("5 Tager vor goodnooz Post")).toEqual({ kind: "offset", days: -5, months: 0 });
    expect(parseTiming("1 Woche nach HV")).toEqual({ kind: "offset", days: 7, months: 0 });
    expect(parseTiming("2 Monate vor HV")).toEqual({ kind: "offset", days: 0, months: -2 });
    expect(parseTiming("5 Tage vor Packstart ( = Late Delivery)")).toEqual({ kind: "offset", days: -5, months: 0 });
    expect(parseTiming("ab 16 Tage vor Magazin Druck")).toEqual({ kind: "offset", days: -16, months: 0 });
    expect(parseTiming("Fr nach HV")).toEqual({ kind: "weekday", weekday: 5, nth: 1, dir: 1 });
    expect(parseTiming("2. So nach HV")).toEqual({ kind: "weekday", weekday: 0, nth: 2, dir: 1 });
  });

  it("the key date itself: empty, or only its name", () => {
    expect(parseTiming("")).toEqual({ kind: "offset", days: 0, months: 0 });
    expect(parseTiming(null)).toEqual({ kind: "offset", days: 0, months: 0 });
    expect(parseTiming("Packstart", "Packstart")).toEqual({ kind: "offset", days: 0, months: 0 });
    expect(parseTiming("ab Packstart", "Packstart")).toEqual({ kind: "offset", days: 0, months: 0 });
    expect(parseTiming("HV", "Hauptversand")).toEqual({ kind: "offset", days: 0, months: 0 });
  });

  it("leaves what cannot be computed to people", () => {
    expect(parseTiming("2. Woche des Folgemonats")).toBeNull();
    expect(parseTiming("Ende des Monats")).toBeNull();
    expect(parseTiming("kurz vor goodnooz Post")).toBeNull();
    expect(parseTiming("Packstart", "Hauptversand")).toBeNull();
  });
});

describe("timingDate", () => {
  it("counts calendar days and never lands on a weekend", () => {
    expect(dueFromTiming("2026-06-26", "2 Tage vor Magazin Druck")).toBe("2026-06-24");
    expect(dueFromTiming("2026-07-07", "1 Tag nach Packstart")).toBe("2026-07-08");
    expect(dueFromTiming("2026-07-15", "2 Tage nach HV")).toBe("2026-07-17");
    // Wed 15.07. + 3 = Sat 18.07. → Fri 17.07.; + 4 = Sun → Fri as well.
    expect(dueFromTiming("2026-07-15", "3 Tage nach HV")).toBe("2026-07-17");
    expect(dueFromTiming("2026-07-15", "4 Tage nach HV")).toBe("2026-07-17");
    expect(avoidWeekend("2026-07-20")).toBe("2026-07-20");
  });

  it("months keep the day, clamped to the month's end", () => {
    expect(dueFromTiming("2026-07-15", "2 Monate vor HV")).toBe("2026-05-15");
    expect(timingDate("2026-03-31", { kind: "offset", days: 0, months: -1 })).toBe("2026-02-27"); // 28.02. is a Saturday
  });

  it("a named weekday is kept as written", () => {
    expect(dueFromTiming("2026-07-15", "Fr nach HV")).toBe("2026-07-17");
    expect(dueFromTiming("2026-07-15", "So nach HV")).toBe("2026-07-19");
    expect(dueFromTiming("2026-07-15", "2. So nach HV")).toBe("2026-07-26");
    expect(dueFromTiming("2026-07-17", "Fr nach HV")).toBe("2026-07-24");
  });

  it("nothing without a key date or a computable rule", () => {
    expect(dueFromTiming(null, "2 Tage vor HV")).toBeNull();
    expect(dueFromTiming("2026-07-15", "Ende des Monats")).toBeNull();
  });
});

describe("namesAnchor", () => {
  it("finds the key date a rule talks about", () => {
    expect(namesAnchor("2 Tage vor Magazin Druck", "Magazin Druck")).toBe(true);
    expect(namesAnchor("1 Woche nach HV", "Hauptversand")).toBe(true);
    expect(namesAnchor("8 Tage nach Hauptversand", "Hauptversand")).toBe(true);
    expect(namesAnchor("Packstart", "Packstart")).toBe(true);
    expect(namesAnchor("2 Tage vor Packstart", "Magazin Druck")).toBe(false);
    expect(namesAnchor("2. Woche des Folgemonats", "Hauptversand")).toBe(false);
  });
});
