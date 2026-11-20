"use client";

import type { useToast } from "@/components/ui/toast";
import { loadedEn } from "@/lib/i18n/load-en";
import type { Locale } from "@/lib/i18n/locale";
import deTiming from "@/lib/i18n/de/timing";

// "Mitverschieben?" after a key date moved (ADR 022). Loaded only when it is needed, so the space
// page stays within its JS budget.

export function askTimingShift(o: { locale: Locale; toast: ReturnType<typeof useToast>; workspaceId: string; ticketId: string; from: string; count: number; onMoved: () => void }) {
  const t = (o.locale === "en" ? loadedEn()?.timing : undefined) ?? deTiming;
  o.toast({
    message: t.ask(o.count),
    duration: 15_000,
    action: {
      label: t.move,
      onClick: async () => {
        const res = await fetch(`/api/w/${o.workspaceId}/tickets/${o.ticketId}/timing-shift`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ from: o.from }) }).catch(() => null);
        const data = res?.ok ? ((await res.json()) as { moved: number }) : null;
        if (!data) return o.toast({ message: t.moveFailed, tone: "error" });
        o.toast({ message: t.moved(data.moved), tone: "success" });
        o.onMoved();
      },
    },
  });
}
