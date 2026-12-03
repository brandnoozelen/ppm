import { describe, expect, it } from "vitest";
import { attachmentMarkdown, mentionedUserIds, parseInline, parseMarkdown } from "./markdown";

describe("parseInline", () => {
  it("handles bold, italic and code", () => {
    expect(parseInline("a **fett** und *kursiv* und `code`")).toEqual([
      { t: "text", v: "a " },
      { t: "strong", c: [{ t: "text", v: "fett" }] },
      { t: "text", v: " und " },
      { t: "em", c: [{ t: "text", v: "kursiv" }] },
      { t: "text", v: " und " },
      { t: "code", v: "code" },
    ]);
  });

  it("does not treat snake_case or 2*3*4 as italic", () => {
    expect(parseInline("my_var_name")).toEqual([{ t: "text", v: "my_var_name" }]);
    expect(parseInline("2 * 3 * 4")).toEqual([{ t: "text", v: "2 * 3 * 4" }]);
  });

  it("allows http(s) and mailto links only", () => {
    expect(parseInline("[Docs](https://example.com/a)")).toEqual([{ t: "link", href: "https://example.com/a", c: [{ t: "text", v: "Docs" }] }]);
    expect(parseInline("[x](javascript:alert(1))")).toEqual([{ t: "text", v: "[x](javascript:alert(1))" }]);
    expect(parseInline("[x](data:text/html,hi)")[0]).toEqual({ t: "text", v: "[x](data:text/html,hi)" });
  });

  it("auto-links bare URLs without trailing punctuation", () => {
    expect(parseInline("Siehe https://firma.de/x.")).toEqual([
      { t: "text", v: "Siehe " },
      { t: "link", href: "https://firma.de/x", c: [{ t: "text", v: "https://firma.de/x" }] },
      { t: "text", v: "." },
    ]);
  });

  it("keeps HTML as plain text", () => {
    expect(parseInline("<img src=x onerror=alert(1)>")).toEqual([{ t: "text", v: "<img src=x onerror=alert(1)>" }]);
  });

  it("parses mentions", () => {
    expect(parseInline("Hallo @[Lea Becker](u_1)!")).toEqual([
      { t: "text", v: "Hallo " },
      { t: "mention", name: "Lea Becker", userId: "u_1" },
      { t: "text", v: "!" },
    ]);
  });
});

describe("parseMarkdown", () => {
  it("builds paragraphs, lists and code blocks", () => {
    const blocks = parseMarkdown("Intro\nzweite Zeile\n\n- eins\n- zwei\n\n1. a\n2. b\n\n```\nnpm i\n```");
    expect(blocks.map((b) => b.t)).toEqual(["p", "ul", "ol", "pre"]);
    expect(blocks[1]).toEqual({ t: "ul", items: [[{ t: "text", v: "eins" }], [{ t: "text", v: "zwei" }]] });
    expect(blocks[3]).toEqual({ t: "pre", v: "npm i" });
  });
});

describe("mentionedUserIds", () => {
  it("returns unique ids", () => {
    expect(mentionedUserIds("@[A](u1) und @[B](u2) und nochmal @[A](u1)")).toEqual(["u1", "u2"]);
  });
});

describe("toolbar formats (Sprint 11d)", () => {
  it("underline, strike and headings", () => {
    expect(parseInline("++unter++ und ~~weg~~")).toEqual([
      { t: "u", c: [{ t: "text", v: "unter" }] },
      { t: "text", v: " und " },
      { t: "del", c: [{ t: "text", v: "weg" }] },
    ]);
    expect(parseMarkdown("# Titel\n## Unter\nText\n#### kein Titel")).toEqual([
      { t: "h", level: 1, c: [{ t: "text", v: "Titel" }] },
      { t: "h", level: 2, c: [{ t: "text", v: "Unter" }] },
      { t: "p", c: [{ t: "text", v: "Text\n#### kein Titel" }] },
    ]);
    expect(parseInline("a ++ b ++ c")).toEqual([{ t: "text", v: "a ++ b ++ c" }]);
  });
});

describe("files of this app in Markdown (feedback 2026-12-03)", () => {
  const ws = "11111111-2222-3333-4444-555555555555";
  const key = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const url = `/api/w/${ws}/attachments/${key}`;

  it("shows an image only for an attachment of this app", () => {
    expect(parseInline(`![Skizze](${url})`)).toEqual([{ t: "img", src: url, alt: "Skizze" }]);
    // A foreign image is never loaded – it stays text (and the inner link is not followed).
    expect(parseInline("![x](https://example.com/a.png)").some((n) => n.t === "img")).toBe(false);
    expect(parseInline(`![x](${url}?download=1)`).some((n) => n.t === "img")).toBe(false);
    expect(parseInline("![x](/api/w/../attachments/x)").some((n) => n.t === "img")).toBe(false);
  });

  it("allows download links to attachments, nothing else relative", () => {
    expect(parseInline(`[Briefing.pdf](${url}?download=1)`)).toEqual([{ t: "link", href: `${url}?download=1`, c: [{ t: "text", v: "Briefing.pdf" }] }]);
    expect(parseInline("[x](/settings)").some((n) => n.t === "link")).toBe(false);
    expect(parseInline("[x](javascript:alert(1))").some((n) => n.t === "link")).toBe(false);
  });

  it("writes the Markdown for a dropped file", () => {
    expect(attachmentMarkdown({ fileName: "Foto [neu].png", url, image: true })).toBe(`![Foto  neu .png](${url})`);
    expect(attachmentMarkdown({ fileName: "Briefing.pdf", url, image: false })).toBe(`[Briefing.pdf](${url}?download=1)`);
  });
});
