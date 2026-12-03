import { describe, expect, it } from "vitest";
import { groupByTask, plainExcerpt, sectionOf, tabOf } from "./inbox-model";

const now = new Date(2026, 10, 30, 12, 0);
const n = (over: Partial<Parameters<typeof tabOf>[0]> = {}) => ({ id: "n1", type: "assigned", ticketId: "t1", createdAt: new Date(2026, 10, 30, 9).toISOString(), readAt: null, snoozedUntil: null, clearedAt: null, ...over });

describe("tabOf", () => {
  it("sorts into Primär, Andere, Später, Gelöscht", () => {
    expect(tabOf(n(), now)).toBe("primary");
    expect(tabOf(n({ type: "due_tomorrow" }), now)).toBe("primary");
    expect(tabOf(n({ type: "field" }), now)).toBe("other");
    expect(tabOf(n({ type: "overdue" }), now)).toBe("primary");
    expect(tabOf(n({ type: "status" }), now)).toBe("other");
    expect(tabOf(n({ snoozedUntil: new Date(2026, 11, 1, 9).toISOString() }), now)).toBe("later");
    // A reminder whose time has come is back in its tab.
    expect(tabOf(n({ snoozedUntil: new Date(2026, 10, 30, 11).toISOString() }), now)).toBe("primary");
    expect(tabOf(n({ clearedAt: now.toISOString(), snoozedUntil: new Date(2026, 11, 1).toISOString() }), now)).toBe("cleared");
  });
});

describe("groupByTask", () => {
  it("one row per task with its newest notification, unread if any is unread", () => {
    const groups = groupByTask([
      n({ id: "a", createdAt: "2026-11-30T08:00:00.000Z", readAt: "2026-11-30T08:10:00.000Z" }),
      n({ id: "b", createdAt: "2026-11-30T10:00:00.000Z", readAt: "2026-11-30T10:10:00.000Z" }),
      n({ id: "c", ticketId: "t2", createdAt: "2026-11-30T09:00:00.000Z" }),
      n({ id: "d", ticketId: null, createdAt: "2026-11-29T09:00:00.000Z" }),
    ]);
    expect(groups.map((g) => [g.latest.id, g.items.length, g.unread])).toEqual([["b", 2, false], ["c", 1, true], ["d", 1, true]]);
  });
});

it("sectionOf: Heute, Gestern, Letzte 7 Tage, Älter – in the person's time zone", () => {
  const at = new Date("2026-11-30T11:00:00Z");
  const tz = "Europe/Berlin";
  expect(sectionOf("2026-11-29T23:05:00Z", at, tz)).toBe("today"); // 00:05 in Berlin
  expect(sectionOf("2026-11-29T22:55:00Z", at, tz)).toBe("yesterday");
  expect(sectionOf("2026-11-24T10:00:00Z", at, tz)).toBe("week");
  expect(sectionOf("2026-11-23T10:00:00Z", at, tz)).toBe("older");
  expect(sectionOf("2026-11-29T23:05:00Z", at, "Nowhere/Unknown")).toBe("today");
});

it("plainExcerpt: one line without Markdown, mentions as @Name", () => {
  expect(plainExcerpt("@[Melanie Sauck](u1) **Vielen Dank.**\nIst für mich [alles](https://x.de) fein!")).toBe("@Melanie Sauck Vielen Dank. Ist für mich alles fein!");
  expect(plainExcerpt("a".repeat(200), 10)).toBe("aaaaaaaaa…");
});
