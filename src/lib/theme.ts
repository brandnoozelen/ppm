// Personal colors (ADR 014): four chosen colors – accent, rail, sidebar, background – and every other
// token derived from them for light and dark, with text contrast corrected to WCAG AA. Pure: used by
// the server (inline <style> in the workspace layout) and the settings preview.

export type ThemeColors = { accent: string; rail: string; sidebar: string; content: string };
export type ThemeMode = "system" | "light" | "dark";
export const THEME_MODES: readonly ThemeMode[] = ["system", "light", "dark"];
export const THEME_COOKIE = "theme";

export const PRESETS = {
  emu: { accent: "#9a4a16", rail: "#2a1f18", sidebar: "#f4f0ea", content: "#ffffff" },
  ozean: { accent: "#1f5aa6", rail: "#14202e", sidebar: "#eaf0f7", content: "#ffffff" },
  wald: { accent: "#2a6b3c", rail: "#16241b", sidebar: "#ebf2ec", content: "#ffffff" },
  graphit: { accent: "#3f4450", rail: "#1b1d22", sidebar: "#eeeff2", content: "#ffffff" },
} as const satisfies Record<string, ThemeColors>;
export type PresetName = keyof typeof PRESETS;
export const DEFAULT_COLORS: ThemeColors = PRESETS.emu;

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
export function isThemeColors(v: unknown): v is ThemeColors {
  const o = v as Partial<ThemeColors> | null;
  return Boolean(o) && isHex(o!.accent) && isHex(o!.rail) && isHex(o!.sidebar) && isHex(o!.content);
}
export const sameColors = (a: ThemeColors, b: ThemeColors) =>
  (["accent", "rail", "sidebar", "content"] as const).every((k) => a[k].toLowerCase() === b[k].toLowerCase());

// --- color math -----------------------------------------------------------------------------------

type RGB = [number, number, number];
const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = ([r, g, b]: RGB) => `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;

/** Mixes `b` into `a` by `amount` (0 = a, 1 = b). */
export function mix(a: string, b: string, amount: number): string {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * amount) as RGB);
}

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const isDark = (hex: string) => luminance(hex) < 0.18;

/** Moves `color` towards black or white until it reaches `min` contrast on every background. */
export function ensureContrast(color: string, backgrounds: string[], min: number): string {
  if (backgrounds.every((bg) => contrast(color, bg) >= min)) return color;
  const target = backgrounds.some((bg) => isDark(bg)) && !backgrounds.some((bg) => !isDark(bg)) ? "#ffffff" : "#000000";
  for (let step = 1; step <= 20; step++) {
    const c = mix(color, target, step / 20);
    if (backgrounds.every((bg) => contrast(c, bg) >= min)) return c;
  }
  return target;
}

/** The same hue, mixed towards black until its luminance is at most `max` (dark-mode surfaces). */
function deepen(color: string, max: number): string {
  for (let step = 0; step <= 40; step++) {
    const c = mix(color, "#000000", step / 40);
    if (luminance(c) <= max) return c;
  }
  return "#000000";
}

/** Black or white text, whichever reads better on `bg`. */
const onColor = (bg: string) => (contrast("#ffffff", bg) >= contrast("#000000", bg) ? "#ffffff" : "#000000");

// --- tokens ---------------------------------------------------------------------------------------

export type ThemeVars = Record<string, string>;
export type DerivedTheme = { light: ThemeVars; dark: ThemeVars; adjusted: boolean };

/** All tokens that follow the chosen colors (src/app/globals.css). Meaning colors never change. */
export function deriveTheme(colors: ThemeColors): DerivedTheme {
  const content = colors.content;
  const sidebar = colors.sidebar;
  const bg = mix(content, sidebar, 0.5);
  // Text keeps a hint of the rail's hue, readable on every light surface.
  const text = ensureContrast(mix(colors.rail, "#000000", 0.2), [content, sidebar, bg], 12);
  const secondary = ensureContrast(mix(text, sidebar, 0.15), [content, sidebar, bg], 9);
  const muted = ensureContrast(mix(text, sidebar, 0.45), [content, sidebar, bg], 4.5);
  const accent = ensureContrast(colors.accent, [content, bg, sidebar], 4.5);
  const accentStrong = ensureContrast(mix(accent, "#000000", 0.2), [content, bg, sidebar, mix(content, accent, 0.06)], 4.5);
  const railFg = ensureContrast("#f4f0ea", [colors.rail], 7);
  const light: ThemeVars = {
    "--content": content,
    "--surface": content,
    "--sidebar": sidebar,
    "--bg": bg,
    "--hover": bg,
    "--border": mix(sidebar, text, 0.15),
    "--border-subtle": mix(sidebar, content, 0.4),
    "--text": text,
    "--secondary": secondary,
    "--muted": muted,
    "--accent": accent,
    "--accent-hover": accentStrong,
    "--accent-strong": accentStrong,
    "--accent-soft": mix(content, accent, 0.06),
    "--accent-contrast": onColor(accent),
    "--focus": accent,
    "--status-open-bg": mix(sidebar, text, 0.06),
    "--status-open-fg": secondary,
    "--rail": colors.rail,
    "--rail-hover": mix(colors.rail, railFg, 0.12),
    "--rail-fg": railFg,
    "--rail-muted": ensureContrast(mix(railFg, colors.rail, 0.25), [colors.rail], 4.5),
  };

  // Dark: deep tones in the rail's hue, the accent lightened until it reads on them.
  const dContent = deepen(colors.rail, 0.008);
  const dSurface = deepen(colors.rail, 0.012);
  const dBg = deepen(colors.rail, 0.016);
  const dText = ensureContrast(mix(sidebar, "#ffffff", 0.3), [dContent, dSurface, dBg], 12);
  const dSecondary = ensureContrast(mix(dText, dSurface, 0.12), [dContent, dSurface, dBg], 9);
  const dMuted = ensureContrast(mix(dText, dSurface, 0.38), [dContent, dSurface, dBg], 4.5);
  const dAccent = ensureContrast(mix(colors.accent, "#ffffff", 0.25), [dContent, dSurface, dBg], 4.5);
  const dAccentStrong = ensureContrast(mix(dAccent, "#ffffff", 0.25), [dContent, dSurface, dBg, mix(dContent, dAccent, 0.12)], 4.5);
  const dRail = deepen(colors.rail, 0.005);
  const dRailFg = ensureContrast("#f4f0ea", [dRail], 7);
  const dark: ThemeVars = {
    "--content": dContent,
    "--surface": dSurface,
    "--sidebar": dSurface,
    "--bg": dBg,
    "--hover": dBg,
    "--border": mix(dSurface, dText, 0.18),
    "--border-subtle": mix(dSurface, dText, 0.08),
    "--text": dText,
    "--secondary": dSecondary,
    "--muted": dMuted,
    "--accent": dAccent,
    "--accent-hover": dAccentStrong,
    "--accent-strong": dAccentStrong,
    "--accent-soft": mix(dContent, dAccent, 0.12),
    "--accent-contrast": onColor(dAccent),
    "--focus": dAccent,
    "--status-open-bg": mix(dSurface, dText, 0.18),
    "--status-open-fg": dText,
    "--rail": dRail,
    "--rail-hover": mix(dRail, dRailFg, 0.12),
    "--rail-fg": dRailFg,
    "--rail-muted": ensureContrast(mix(dRailFg, dRail, 0.25), [dRail], 4.5),
  };
  return { light, dark, adjusted: accent.toLowerCase() !== colors.accent.toLowerCase() };
}

const block = (vars: ThemeVars) => Object.entries(vars).map(([k, v]) => `${k}:${v};`).join("");

/**
 * CSS for the chosen colors, with the same selectors as globals.css so it wins by coming later.
 * Values are validated hex colors – nothing user-typed reaches the stylesheet otherwise.
 */
export function themeCss(colors: ThemeColors): string {
  if (!isThemeColors(colors)) return "";
  const { light, dark } = deriveTheme(colors);
  return `:root{${block(light)}}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${block(dark)}}}:root[data-theme="dark"]{${block(dark)}}`;
}

/**
 * Browser only: shows the mode at once and keeps it for this device. Written in the browser – a
 * server action would re-render the layout with the old cookie first and undo the switch.
 */
export function applyThemeMode(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
  document.cookie = mode === "system" ? `${THEME_COOKIE}=; path=/; max-age=0; samesite=lax` : `${THEME_COOKIE}=${mode}; path=/; max-age=31536000; samesite=lax`;
}
