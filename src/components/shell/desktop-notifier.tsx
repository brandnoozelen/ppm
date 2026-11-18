"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Browser notifications while PPM is open in a tab (ADR 015). Polls the workspace's new unread
// notifications once a minute; the server applies the person's switch and quiet time.

const POLL_MS = 60_000;

export function DesktopNotifier({ workspaceId, workspaceName, enabled }: { workspaceId: string; workspaceName: string; enabled: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled || typeof Notification === "undefined") return;
    let cursor = new Date().toISOString();
    let stopped = false;
    const poll = async () => {
      if (Notification.permission !== "granted") return;
      const res = await fetch(`/api/w/${workspaceId}/notifications/recent?after=${encodeURIComponent(cursor)}`).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { now?: string; items?: Array<{ id: string; text: string; url: string }> } | null;
      if (stopped || !res?.ok || !data?.now) return;
      cursor = data.now;
      for (const item of data.items ?? []) {
        const n = new Notification(workspaceName, { body: item.text, tag: item.id });
        n.onclick = () => {
          window.focus();
          router.push(item.url);
          n.close();
        };
      }
    };
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled, workspaceId, workspaceName, router]);
  return null;
}
