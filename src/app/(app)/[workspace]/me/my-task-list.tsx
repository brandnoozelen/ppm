"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MyTask } from "@/db/queries/tickets";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatDue, type DueBucket } from "@/components/tickets/list-model";
import { PriorityIcon } from "@/components/tickets/pickers";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/i18n/client";
import deBulk from "@/lib/i18n/de/bulk";
import deExplorer from "@/lib/i18n/de/explorer";
import deList from "@/lib/i18n/de/list";
import deMe from "@/lib/i18n/de/me";
import dePriority from "@/lib/i18n/de/priority";

const MESSAGES = { bulk: deBulk, explorer: deExplorer, list: deList, me: deMe, priority: dePriority };
const PRIORITY_KEYS = ["none", "low", "medium", "high", "urgent"] as const;
/** The bulk endpoint takes at most this many ids per request. */
const CHUNK = 200;

export type MyTaskGroup = { bucket: DueBucket; label: string; tasks: MyTask[] };

/**
 * "Meine Aufgaben" with selection (feedback 2026-12-02): old tasks can be deleted in one go instead
 * of opening each one. A section's checkbox selects all of it (e.g. everything overdue).
 */
export function MyTaskList({ groups, slug, workspaceId }: { groups: MyTaskGroup[]; slug: string; workspaceId: string }) {
  const t = useT(MESSAGES);
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const visible = groups.map((g) => ({ ...g, tasks: g.tasks.filter((x) => !gone.has(x.id)) })).filter((g) => g.tasks.length > 0);
  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const clear = () => {
    setSelected(new Set());
    setConfirming(false);
  };

  const remove = async () => {
    const ids = [...selected];
    setBusy(true);
    setGone((prev) => new Set([...prev, ...ids]));
    const deleted: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += CHUNK) {
        const res = await fetch(`/api/w/${workspaceId}/tickets`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ticketIds: ids.slice(i, i + CHUNK) }),
        });
        if (!res.ok) throw new Error(`delete_failed_${res.status}`);
        deleted.push(...((await res.json()) as { deleted: string[] }).deleted);
      }
      toast({ message: t.bulk.bulkDeleted(deleted.length), tone: "success" });
    } catch (e) {
      console.warn("my tasks: bulk delete failed", e instanceof Error ? e.message : "unknown");
      // Show again what was not deleted.
      setGone((prev) => new Set([...prev].filter((id) => !ids.includes(id) || deleted.includes(id))));
      toast({ message: t.explorer.saveFailed, tone: "error" });
    } finally {
      setBusy(false);
      clear();
      router.refresh();
    }
  };

  return (
    <>
      {visible.map((g) => {
        const ids = g.tasks.map((x) => x.id);
        const all = ids.every((id) => selected.has(id));
        const some = !all && ids.some((id) => selected.has(id));
        return (
          <section key={g.bucket} aria-labelledby={`me-${g.bucket}`} className="mb-6">
            <div className="mb-2 flex items-center gap-3 px-4">
              <input
                type="checkbox"
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = some;
                }}
                onChange={(e) => toggle(ids, e.target.checked)}
                aria-label={t.me.selectAllIn(g.label, ids.length)}
                className="size-4 shrink-0 accent-[var(--accent)]"
              />
              <h2 id={`me-${g.bucket}`} className={cn("text-[13px] font-semibold", g.bucket === "overdue" && "text-prio-urgent-ink")}>
                {g.label} <span className="font-normal text-muted">{g.tasks.length}</span>
              </h2>
            </div>
            <ul className="rounded-[var(--radius-card)] border border-border bg-surface">
              {g.tasks.map((task) => {
                const prio = t.priority[PRIORITY_KEYS[task.priority] ?? "none"];
                return (
                  <li key={task.id} className={cn("flex items-center gap-3 border-b border-border pl-4 last:border-0", selected.has(task.id) && "bg-hover")}>
                    <input
                      type="checkbox"
                      checked={selected.has(task.id)}
                      onChange={(e) => toggle([task.id], e.target.checked)}
                      aria-label={t.me.selectTask(task.key, task.title)}
                      className="size-4 shrink-0 accent-[var(--accent)]"
                    />
                    <Link href={`/${slug}/p/${task.projectKey}?t=${task.key}`} className="flex min-w-0 flex-1 items-center gap-3 py-2 pr-4 text-[13px] hover:bg-bg">
                      <span title={prio}>
                        <PriorityIcon priority={task.priority} />
                        <span className="sr-only">{prio}</span>
                      </span>
                      <span className="w-20 shrink-0 font-mono text-xs text-muted">{task.key}</span>
                      <span className="min-w-0 flex-1 truncate">{task.title}</span>
                      <span className="hidden items-center gap-1.5 text-xs text-muted sm:inline-flex">
                        <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: task.projectColor }} />
                        {task.projectName}
                      </span>
                      <span className="w-24 shrink-0 text-xs text-muted">{task.statusName}</span>
                      <span className={cn("w-14 shrink-0 text-right text-xs tabular-nums", g.bucket === "overdue" ? "font-medium text-prio-urgent-ink" : "text-muted")}>
                        {formatDue(task.dueDate, locale)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {selected.size > 0 ? (
        <div role="region" aria-label={t.bulk.bulkRegion} className="fixed bottom-6 left-1/2 z-30 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-[var(--radius-card)] border border-border bg-surface px-3 py-1.5 shadow-float">
          <span className="mr-2 text-[13px] font-semibold" aria-live="polite">{t.list.selected(selected.size)}</span>
          {confirming ? (
            <>
              <span className="text-[13px]">{t.bulk.bulkDeleteConfirm(selected.size)}</span>
              <Button variant="danger" size="sm" disabled={busy} onClick={() => void remove()}>{t.bulk.bulkDelete}</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>{t.list.cancel}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>{t.bulk.bulkDelete}</Button>
              <Button variant="ghost" size="sm" onClick={clear}>{t.list.clearSelection}</Button>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
