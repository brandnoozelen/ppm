import { describe, expect, it, vi } from "vitest";
import { isoWeek } from "@/components/dashboard/charts";
import { relativeTime } from "./relative-time";

vi.mock("server-only", () => ({}));

describe("isoWeek", () => {
  it.each([
    ["2026-01-01", 1], // Thursday
    ["2026-10-05", 41],
    ["2026-12-31", 53],
    ["2027-01-04", 1],
    ["2021-01-03", 53], // Sunday belongs to the last week of 2020
  ])("%s → KW %i", (date, week) => {
    expect(isoWeek(date)).toBe(week);
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-10-07T12:00:00Z");
  it.each([
    ["2026-10-07T11:59:30Z", "vor 30 Sekunden"],
    ["2026-10-07T11:55:00Z", "vor 5 Minuten"],
    ["2026-10-07T09:00:00Z", "vor 3 Stunden"],
    ["2026-10-06T12:00:00Z", "gestern"],
  ])("%s → %s", (iso, text) => {
    expect(relativeTime(iso, now)).toBe(text);
  });
});

describe("digest lines", () => {
  it("describe each notification type in German", async () => {
    const { describeNotification, dueWhen } = await import("./notification-text");
    const base = { actor: "Lea", key: "MKT-3", title: "Banner", payload: {} };
    expect(describeNotification({ ...base, type: "assigned" })).toBe("Lea hat dir MKT-3 „Banner“ zugewiesen");
    expect(describeNotification({ ...base, type: "status", payload: { to: "Review" } })).toBe("Lea hat MKT-3 „Banner“ auf „Review“ gesetzt");
    expect(describeNotification({ ...base, actor: null, type: "due_tomorrow" })).toBe("MKT-3 „Banner“ ist morgen fällig");
    // Read later, the reminder says what is true then (feedback 2026-12-03).
    const due = { ...base, actor: null, type: "due_tomorrow", payload: { due: "2026-12-03" } };
    expect(describeNotification({ ...due, today: "2026-12-02" })).toBe("MKT-3 „Banner“ ist morgen fällig");
    expect(describeNotification({ ...due, today: "2026-12-03" })).toBe("MKT-3 „Banner“ ist heute fällig");
    expect(describeNotification({ ...due, today: "2026-12-05" })).toBe("MKT-3 „Banner“ war am 03.12. fällig");
    expect(dueWhen({ due: "2026-12-03" }, "2026-11-30")?.when).toBe("later");
    expect(dueWhen({ due: "kaputt" }, "2026-12-03")).toBeNull();
    expect(describeNotification({ ...base, type: "due_changed", payload: { due: "2026-12-19" } })).toBe("Lea hat das Fälligkeitsdatum von MKT-3 „Banner“ auf 19.12. festgelegt");
    expect(describeNotification({ ...base, type: "field", payload: { field: "Anlieferung", to: "avisiert" } })).toBe("Lea hat Anlieferung von MKT-3 „Banner“ auf „avisiert“ gesetzt");
    expect(describeNotification({ ...base, actor: null, type: "overdue", payload: { due: "2026-12-02" } })).toBe("MKT-3 „Banner“ war am 02.12. fällig");
    expect(describeNotification({ ...base, actor: null, type: "start_today", payload: { start: "2026-12-03" }, today: "2026-12-03" })).toBe("MKT-3 „Banner“ startet heute");
    // From a sync: no person, the tool is named (feedback 2026-12-03).
    expect(describeNotification({ ...base, actor: null, type: "status", payload: { to: "Erledigt", source: "ClickUp" } })).toBe("ClickUp hat MKT-3 „Banner“ auf „Erledigt“ gesetzt");
  });
});
