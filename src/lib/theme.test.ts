import { describe, expect, it } from "vitest";
import { contrast, deriveTheme, isThemeColors, PRESETS, themeCss, type ThemeColors } from "./theme";

const CASES: Array<[string, ThemeColors]> = [
  ...Object.entries(PRESETS),
  ["yellow accent", { accent: "#f5c400", rail: "#2a1f18", sidebar: "#f4f0ea", content: "#ffffff" }],
  ["light rail", { accent: "#9a4a16", rail: "#e0e0e0", sidebar: "#f4f0ea", content: "#ffffff" }],
  ["dark background", { accent: "#ff6b5b", rail: "#000000", sidebar: "#222222", content: "#111111" }],
  ["pink everything", { accent: "#f15bb5", rail: "#f15bb5", sidebar: "#fde2f1", content: "#fff5fb" }],
];

describe("theme", () => {
  it.each(CASES)("%s: every text token reaches WCAG AA in light and dark", (_, colors) => {
    const theme = deriveTheme(colors);
    for (const v of [theme.light, theme.dark]) {
      for (const bg of [v["--content"]!, v["--bg"]!, v["--sidebar"]!]) {
        for (const fg of ["--text", "--secondary", "--muted", "--accent", "--accent-strong"]) {
          expect(contrast(v[fg]!, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(v["--accent-contrast"]!, v["--accent"]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v["--rail-fg"]!, v["--rail"]!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v["--rail-muted"]!, v["--rail"]!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("reports when the accent had to be adjusted", () => {
    expect(deriveTheme(PRESETS.emu).adjusted).toBe(false);
    expect(deriveTheme({ ...PRESETS.emu, accent: "#f5c400" }).adjusted).toBe(true);
  });

  it("only valid hex colors reach the stylesheet", () => {
    expect(isThemeColors({ accent: "#fff", rail: "#000000", sidebar: "#000000", content: "#000000" })).toBe(false);
    expect(themeCss({ accent: "red;}body{display:none", rail: "#000000", sidebar: "#000000", content: "#000000" })).toBe("");
    expect(themeCss(PRESETS.wald)).toMatch(/^:root\{--content:#ffffff;/);
  });
});
