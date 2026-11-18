"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Check } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { deriveTheme, isHex, PRESETS, sameColors, THEME_MODES, type PresetName, type ThemeColors, type ThemeMode } from "@/lib/theme";
import { saveColorsAction, saveWorkspaceColorsAction, setThemeModeAction, type PrefsResult } from "./actions";
import dePreferences from "@/lib/i18n/de/preferences";

const MESSAGES = { preferences: dePreferences };
const KEYS = ["accent", "rail", "sidebar", "content"] as const;

type Props = { workspaceId: string; mode: ThemeMode; colors: ThemeColors; workspaceDefault: ThemeColors; canSetDefault: boolean; userName: string };

export function AppearanceForm({ workspaceId, mode: initialMode, colors: initial, workspaceDefault, canSetDefault, userName }: Props) {
  const t = useT(MESSAGES);
  const router = useRouter();
  const [mode, setMode] = useState(initialMode);
  const [colors, setColors] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [result, setResult] = useState<PrefsResult | null>(null);
  const [pending, startTransition] = useTransition();
  const theme = useMemo(() => deriveTheme(colors), [colors]);
  const preset = (Object.keys(PRESETS) as PresetName[]).find((p) => sameColors(PRESETS[p], colors));

  const chooseMode = (next: ThemeMode) => {
    setMode(next);
    // Visible at once; the cookie keeps it for this device.
    const root = document.documentElement;
    if (next === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", next);
    startTransition(() => setThemeModeAction(next));
  };
  const run = (action: () => Promise<PrefsResult>) =>
    startTransition(async () => {
      const r = await action();
      setResult(r);
      if (r.ok) router.refresh();
    });

  // The preview shows the dark variant when dark is chosen (no OS check: it would differ from the server render).
  const dark = mode === "dark";
  const v = dark ? theme.dark : theme.light;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div role="radiogroup" aria-label={t.preferences.appearance} className="flex flex-wrap gap-2">
          {THEME_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => chooseMode(m)}
              className={cn("h-10 rounded-[var(--radius-field)] border px-4 text-sm font-medium", mode === m ? "border-accent bg-accent text-accent-contrast" : "border-border bg-content hover:bg-hover")}
            >
              {t.preferences.modes[m]}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{t.preferences.modeHint}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t.preferences.presets}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(PRESETS) as PresetName[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={preset === p}
                  onClick={() => setColors(PRESETS[p])}
                  className={cn("flex flex-col items-center gap-2 rounded-[var(--radius-card)] border p-2 text-sm", preset === p ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-border bg-content hover:bg-hover")}
                >
                  <span aria-hidden className="flex h-8 w-full overflow-hidden rounded-[var(--radius-badge)]">
                    <span className="w-1/4" style={{ backgroundColor: PRESETS[p].rail }} />
                    <span className="w-1/4" style={{ backgroundColor: PRESETS[p].sidebar }} />
                    <span className="w-1/2" style={{ backgroundColor: PRESETS[p].accent }} />
                  </span>
                  {t.preferences.presetNames[p]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t.preferences.ownColors}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {KEYS.map((k) => {
                const name = t.preferences.colorNames[k];
                return (
                  <div key={k} className="flex flex-col gap-1">
                    <span className="text-[13px] text-muted">{name}</span>
                    <span className="flex h-10 items-center gap-2 rounded-[var(--radius-field)] border border-border bg-content px-2">
                      <input
                        type="color"
                        aria-label={name}
                        value={colors[k]}
                        onChange={(e) => {
                          setColors({ ...colors, [k]: e.target.value });
                          setDrafts({ ...drafts, [k]: "" });
                        }}
                        className="size-7 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0"
                      />
                      <input
                        aria-label={t.preferences.hexOf(name)}
                        value={drafts[k] || colors[k].toUpperCase()}
                        maxLength={7}
                        onChange={(e) => {
                          const value = e.target.value.trim();
                          setDrafts({ ...drafts, [k]: value });
                          if (isHex(value)) setColors({ ...colors, [k]: value.toLowerCase() });
                        }}
                        className="min-w-0 flex-1 bg-transparent font-mono text-sm uppercase"
                      />
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted">{t.preferences.colorHint}</p>
          </fieldset>

          <p className="flex items-start gap-2 rounded-[var(--radius-card)] bg-hover p-3 text-sm" role="status">
            <Check size={16} className="mt-0.5 shrink-0 text-status-done-ink" />
            <span>
              <strong>{theme.adjusted ? t.preferences.contrastAdjusted : t.preferences.contrastOk}</strong> {t.preferences.contrastText}
            </span>
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">{t.preferences.preview}</h3>
          {/* A miniature of the app in the chosen colors (inline values, not the page's tokens). */}
          <div aria-hidden className="flex h-64 overflow-hidden rounded-[var(--radius-card)] border border-border" style={{ backgroundColor: v["--content"] }}>
            <div className="flex w-12 flex-col items-center gap-2 py-3" style={{ backgroundColor: v["--rail"] }}>
              <span className="size-7 rounded-md border-2" style={{ borderColor: v["--accent"], backgroundColor: v["--content"] }} />
            </div>
            <div className="flex w-36 flex-col gap-1.5 p-3 text-xs" style={{ backgroundColor: v["--sidebar"], color: v["--secondary"] }}>
              <span className="font-semibold" style={{ color: v["--text"] }}>{userName}</span>
              <span>Dashboard</span>
              <span className="rounded px-1 font-semibold" style={{ backgroundColor: v["--content"], color: v["--accent-strong"] }}>Tickets</span>
              <span style={{ color: v["--muted"] }}>Labels</span>
            </div>
            <div className="flex flex-1 flex-col gap-2 p-3 text-xs" style={{ color: v["--text"] }}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">Marketing</span>
                <span className="rounded px-2 py-1 font-medium" style={{ backgroundColor: v["--accent"], color: v["--accent-contrast"] }}>{t.preferences.previewTicket}</span>
              </div>
              <span className="w-fit rounded bg-status-progress px-1 text-[10px] font-bold text-status-fg">IN ARBEIT</span>
              <span className="flex justify-between border-b pb-1" style={{ borderColor: v["--border-subtle"] }}>Newsletter <span className="text-prio-urgent-ink">Heute</span></span>
              <span className="flex justify-between rounded px-1" style={{ backgroundColor: v["--accent-soft"] }}>Kampagne <span style={{ color: v["--muted"] }}>18. Nov.</span></span>
            </div>
          </div>
          <p className="text-xs text-muted">{t.preferences.previewNote}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={pending} onClick={() => run(() => saveColorsAction({ workspaceId, colors }))}>{t.preferences.save}</Button>
        <Button
          disabled={pending}
          onClick={() => {
            setColors(workspaceDefault);
            run(() => saveColorsAction({ workspaceId, colors: null }));
          }}
        >
          {t.preferences.reset}
        </Button>
        {canSetDefault ? <Button disabled={pending} onClick={() => run(() => saveWorkspaceColorsAction({ workspaceId, colors }))}>{t.preferences.saveDefault}</Button> : null}
        <span role={result && !result.ok ? "alert" : "status"} className={cn("text-xs", result && !result.ok ? "text-prio-urgent-ink" : "text-status-done-ink")}>
          {result ? (result.ok ? result.message : result.error) : ""}
        </span>
      </div>
    </div>
  );
}
