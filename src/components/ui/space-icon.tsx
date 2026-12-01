import { cn } from "@/lib/cn";

// Space icon like ClickUp (feedback 2026-12-01): a rounded square in the space color with the first
// letter of the name (as written: "b" for brandnooz) or the space's own icon. Decorative – the name
// always stands next to it.

const SIZES = { xs: "size-4 text-[9px] rounded-[4px]", sm: "size-5 text-[11px] rounded-[5px]", md: "size-6 text-xs rounded-md" } as const;

/** Black or white on the space color, whichever reads better (WCAG relative luminance). */
export function letterColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contrast with white (1.05 / (l + 0.05)) against contrast with black ((l + 0.05) / 0.05).
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? "#ffffff" : "#000000";
}

export function spaceLetter(name: string): string {
  return Array.from(name.trim())[0] ?? "?";
}

export function SpaceIcon({ name, color, icon, size = "sm", className }: { name: string; color: string; icon?: string | null; size?: keyof typeof SIZES; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center leading-none font-semibold select-none", SIZES[size], className)} style={{ backgroundColor: color, color: letterColor(color) }}>
      {icon || spaceLetter(name)}
    </span>
  );
}
