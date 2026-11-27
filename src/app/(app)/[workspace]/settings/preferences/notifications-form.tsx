"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { NotificationPrefs } from "@/db/queries/notifications";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { EMAIL_MODES, NOTIFICATION_TYPES } from "@/lib/notification-prefs";
import { saveNotificationsAction, type PrefsResult } from "./actions";
import deInboxTools from "@/lib/i18n/de/inboxTools";
import dePreferences from "@/lib/i18n/de/preferences";

const MESSAGES = { inboxTools: deInboxTools, preferences: dePreferences };

type Permission = NotificationPermission | "unsupported";
const noop = () => () => {};
const readPermission = (): Permission => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

export function NotificationsForm({ workspaceId, prefs }: { workspaceId: string; prefs: NotificationPrefs }) {
  const t = useT(MESSAGES);
  const router = useRouter();
  const [email, setEmail] = useState(prefs.email);
  const [desktop, setDesktop] = useState(prefs.desktop);
  const [quietOn, setQuietOn] = useState(Boolean(prefs.quietStart));
  const [start, setStart] = useState(prefs.quietStart ?? "22:00");
  const [end, setEnd] = useState(prefs.quietEnd ?? "07:00");
  const [muted, setMuted] = useState<string[]>(prefs.muted);
  const [result, setResult] = useState<PrefsResult | null>(null);
  const [pending, startTransition] = useTransition();
  // Read after hydration only (the server can't know it); re-read after asking.
  const [asked, setAsked] = useState(0);
  const permission = useSyncExternalStore(noop, readPermission, () => "default" as Permission);
  void asked;

  const ask = async () => {
    if (typeof Notification === "undefined") return;
    await Notification.requestPermission();
    setAsked((n) => n + 1);
    router.refresh();
  };

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await saveNotificationsAction({ workspaceId, prefs: { email, desktop, quiet: quietOn ? { start, end } : null, muted } });
          setResult(r);
          if (r.ok) router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-2">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={desktop} onChange={(e) => setDesktop(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span><strong>{t.preferences.desktop}</strong> {t.preferences.desktopText}</span>
        </label>
        {desktop ? (
          permission === "granted" ? (
            <p className="ml-6 text-xs text-status-done-ink">{t.preferences.browserAllowed}</p>
          ) : permission === "denied" ? (
            <p className="ml-6 text-xs text-prio-high-ink">{t.preferences.browserBlocked}</p>
          ) : permission === "unsupported" ? (
            <p className="ml-6 text-xs text-muted">{t.preferences.browserUnsupported}</p>
          ) : (
            <Button type="button" className="ml-6 w-fit" onClick={() => void ask()}>{t.preferences.allowBrowser}</Button>
          )
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm"><strong>{t.preferences.emailTitle}</strong> {t.preferences.emailText}</legend>
        {EMAIL_MODES.map((m) => (
          <label key={m} className="flex items-start gap-2 text-sm">
            <input type="radio" name="email" value={m} checked={email === m} onChange={() => setEmail(m)} className="mt-0.5 size-4 accent-[var(--accent)]" />
            <span><strong>{t.preferences.emailModes[m][0]}</strong> – {t.preferences.emailModes[m][1]}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm"><strong>{t.preferences.notifyFor}</strong> {t.preferences.notifyForText}</legend>
        {NOTIFICATION_TYPES.map((type) => (
          <label key={type} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!muted.includes(type)}
              onChange={(e) => setMuted((m) => (e.target.checked ? m.filter((x) => x !== type) : [...m, type]))}
              className="size-4 accent-[var(--accent)]"
            />
            {t.inboxTools.types[type]}
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t.preferences.quiet}</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={quietOn} onChange={(e) => setQuietOn(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>{t.preferences.quietText}</span>
        </label>
        {quietOn ? (
          <div className="ml-6 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              {t.preferences.quietFrom}
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required className="h-9 rounded-[var(--radius-field)] border border-border bg-content px-2" />
            </label>
            <label className="flex items-center gap-2">
              {t.preferences.quietTo}
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required className="h-9 rounded-[var(--radius-field)] border border-border bg-content px-2" />
            </label>
          </div>
        ) : null}
      </fieldset>

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>{t.preferences.save}</Button>
        <span role={result && !result.ok ? "alert" : "status"} className={cn("text-xs", result && !result.ok ? "text-prio-urgent-ink" : "text-status-done-ink")}>
          {result ? (result.ok ? result.message : result.error) : ""}
        </span>
      </div>
    </form>
  );
}
