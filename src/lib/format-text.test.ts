import { describe, expect, it } from "vitest";
import { applyFormat, formatForKey } from "./format-text";

const at = (text: string) => {
  // "a[b]c" → value "abc", selection 1..2
  const start = text.indexOf("[");
  const end = text.indexOf("]") - 1;
  return { value: text.replace("[", "").replace("]", ""), start, end };
};
const run = (text: string, format: Parameters<typeof applyFormat>[3]) => {
  const { value, start, end } = at(text);
  const r = applyFormat(value, start, end, format);
  return r.value.slice(0, r.start) + "[" + r.value.slice(r.start, r.end) + "]" + r.value.slice(r.end);
};

describe("applyFormat – inline", () => {
  it.each([
    ["bold", "Das ist [wichtig] hier", "Das ist **[wichtig]** hier"],
    ["italic", "[kursiv]", "*[kursiv]*"],
    ["underline", "[unter]", "++[unter]++"],
    ["strike", "[weg]", "~~[weg]~~"],
    ["code", "[x = 1]", "`[x = 1]`"],
  ] as const)("%s wraps the selection", (format, input, output) => {
    expect(run(input, format)).toBe(output);
  });

  it("a second click removes the format", () => {
    expect(run("Das ist **[wichtig]** hier", "bold")).toBe("Das ist [wichtig] hier");
    expect(run("~~[weg]~~", "strike")).toBe("[weg]");
  });

  it("italic inside bold adds a level instead of breaking the bold", () => {
    expect(run("**[fett]**", "italic")).toBe("***[fett]***");
  });

  it("keeps spaces outside the markers and inserts empty markers at the caret", () => {
    expect(run("Wort [fett ]danach", "bold")).toBe("Wort **[fett]** danach");
    expect(run("Hier []", "bold")).toBe("Hier **[]**");
  });

  it("link: text in brackets, the address selected", () => {
    expect(run("Siehe [Plan]", "link")).toBe("Siehe [Plan]([https://])");
    expect(run("[]", "link")).toBe("[Link]([https://])");
  });
});

describe("applyFormat – lines", () => {
  it("bullets and numbers every selected line, and removes them again", () => {
    expect(run("[eins\nzwei]", "ul")).toBe("[- eins\n- zwei]");
    expect(run("[- eins\n- zwei]", "ul")).toBe("[eins\nzwei]");
    expect(run("[eins\nzwei]", "ol")).toBe("[1. eins\n2. zwei]");
    expect(run("Text\nTit[]el", "heading")).toBe("Text\n## Tit[]el");
  });

  it("an empty line gets the prefix with the caret behind it", () => {
    expect(run("Liste:\n[]", "ul")).toBe("Liste:\n- []");
  });
});

it("Ctrl/⌘ + B, I, U", () => {
  const key = (k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => formatForKey({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
  expect(key("b", { metaKey: true })).toBe("bold");
  expect(key("I", { ctrlKey: true })).toBe("italic");
  expect(key("u", { ctrlKey: true })).toBe("underline");
  expect(key("b")).toBeNull();
  expect(key("b", { ctrlKey: true, shiftKey: true })).toBeNull();
});
