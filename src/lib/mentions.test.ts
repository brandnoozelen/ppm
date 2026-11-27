import { describe, expect, it } from "vitest";
import { mentionedUserIds } from "./markdown";
import { decodeMentions, encodeMentions } from "./mentions";

describe("mentions in the composer", () => {
  it("round-trips stored tokens through the readable form", () => {
    const stored = "Hi @[Claus Kockott Hidalgo](u1), bitte mit @[Len](u2) klären.";
    const { text, mentions } = decodeMentions(stored);
    expect(text).toBe("Hi @Claus Kockott Hidalgo, bitte mit @Len klären.");
    expect(encodeMentions(text, mentions)).toBe(stored);
  });

  it("prefers the longer name and ignores names inside words", () => {
    const map = new Map([["Len", "a"], ["Len Messerschmidt", "b"]]);
    expect(encodeMentions("@Len Messerschmidt und @Lena", map)).toBe("@[Len Messerschmidt](b) und @Lena");
    expect(mentionedUserIds(encodeMentions("@Len, @Len.", map))).toEqual(["a"]);
  });

  it("leaves text without picked people alone", () => {
    expect(encodeMentions("@Niemand (a+b)*", new Map())).toBe("@Niemand (a+b)*");
    expect(encodeMentions("Mail an x@Len", new Map([["Len", "a"]]))).toBe("Mail an x@Len");
  });
});
