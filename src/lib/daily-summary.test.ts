import { describe, expect, it } from "vitest";
import { hasContent, initialsOf, summaryHtml, summarySubject, summaryText, textOn, type DailySummary, type SummaryTask } from "./daily-summary";

const task = (over: Partial<SummaryTask> = {}): SummaryTask => ({
  key: "A2-12",
  projectKey: "A2",
  title: "Google Kampagne <Black Friday>",
  due: "2026-11-16",
  dueTime: null,
  status: { name: "In Bearbeitung", color: "#f59e0b" },
  path: ["Adventskalender 2026", "Vermarktung allgemein", "Vermarktung allgemein"],
  people: [{ id: "u1", name: "Len Messerschmidt" }, { id: "u2", name: "Dana G" }, { id: "u3", name: "Nora" }],
  ...over,
});

const summary = (over: Partial<DailySummary> = {}): DailySummary => ({
  name: "Len",
  workspaceName: "Brandnooz",
  appUrl: "https://ppm.example",
  slug: "brandnooz",
  counts: { today: 1, tomorrow: 0, overdue: 12 },
  today: [task({ key: "W-1", projectKey: "W", title: "Paid Ads", due: "2026-12-01", dueTime: "14:00", status: { name: "Neu", color: "#3a86ff" } })],
  overdue: [task()],
  news: ["Lea hat A2-12 „Banner“ auf „Review“ gesetzt"],
  ...over,
});

describe("daily summary mail (like ClickUp)", () => {
  it("has the counts, both sections, the path, people and +n more", () => {
    const html = summaryHtml(summary());
    expect(summarySubject(summary())).toBe("Tageszusammenfassung | Brandnooz");
    expect(html).toContain("Heute fällig: <b");
    expect(html).toContain("Überfällig");
    expect(html).toContain("IN BEARBEITUNG");
    expect(html).toContain("Adventskalender 2026 &gt; Vermarktung allgemein &gt; <b>Vermarktung allgemein</b>");
    expect(html).toContain("&lt;Black Friday&gt;"); // escaped
    expect(html).toContain('href="https://ppm.example/brandnooz/p/A2?t=A2-12"');
    expect(html).toContain(">LM<");
    expect(html).toContain(">+1<"); // two avatars, then +1
    expect(html).toContain("+ 11 weitere"); // 12 overdue, one shown
    expect(html).toContain("Neuigkeiten");
  });

  it("text version and empty sections", () => {
    const text = summaryText(summary({ counts: { today: 0, tomorrow: 2, overdue: 1 }, today: [], news: [] }));
    expect(text).toContain("Heute fällig: 0 · Morgen: 2 · Überfällig: 1");
    expect(text).not.toContain("\nHeute fällig\n");
    expect(text).toContain("• [IN BEARBEITUNG] A2-12 Google Kampagne <Black Friday> (fällig 16.11.)");
    expect(text).not.toContain("Neuigkeiten");
  });

  it("only sends when there is something due, overdue or new", () => {
    expect(hasContent({ counts: { today: 0, tomorrow: 3, overdue: 0 }, news: [] })).toBe(false);
    expect(hasContent({ counts: { today: 0, tomorrow: 0, overdue: 1 }, news: [] })).toBe(true);
    expect(hasContent({ counts: { today: 0, tomorrow: 0, overdue: 0 }, news: ["x"] })).toBe(true);
  });

  it("readable label text and initials", () => {
    expect(textOn("#1f2937")).toBe("#ffffff");
    expect(textOn("#f5c400")).toBe("#000000");
    expect(textOn("not-a-color")).toBe("#000000");
    expect(initialsOf("Len Messerschmidt")).toBe("LM");
    expect(initialsOf(" ")).toBe("?");
  });
});
