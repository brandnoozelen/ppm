"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { moveTargetsAction, type MoveTarget } from "@/app/(app)/[workspace]/ticket-actions";
import type { TicketRow } from "@/db/queries/tickets";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { More } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/lib/i18n/client";
import { useProjectInfo } from "./context";
import { send, ticketsKey } from "./use-tickets";
import deDetail from "@/lib/i18n/de/detail";
import deLists from "@/lib/i18n/de/lists";

const MESSAGES = { detail: deDetail, lists: deLists };
const field = "h-9 w-full rounded-[var(--radius-field)] border border-border bg-content px-2 text-sm";

/**
 * "…" in the task window (feedback 2026-11-27, Sprint 11d): duplicate, move to another space, delete.
 * Part of the task window's chunk (loaded on demand), so it costs the space page nothing.
 */
export function TicketMenu({ ticket, ticketKey, onOpenKey, onClose }: { ticket: TicketRow; ticketKey: string; onOpenKey: (key: string) => void; onClose: () => void }) {
  const t = useT(MESSAGES);
  const { workspaceId, project } = useProjectInfo();
  const { slug } = useShell();
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<"move" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [targets, setTargets] = useState<MoveTarget[] | null>(null);
  const [spaceId, setSpaceId] = useState("");
  const [listId, setListId] = useState("");
  const key = ticketsKey(project.id);
  const url = `/api/w/${workspaceId}/tickets`;
  const failed = (e: unknown) => toast({ message: (e as Error).message || t.detail.actionFailed, tone: "error" });
  /** The task and its subtasks leave this space's list. */
  const dropFromList = () => qc.setQueryData<TicketRow[]>(key, (list) => list?.filter((x) => x.id !== ticket.id && x.parentId !== ticket.id));

  const duplicate = async () => {
    try {
      const rows = await send<TicketRow[]>("POST", url, { action: "duplicate", ticketIds: [ticket.id] });
      qc.setQueryData<TicketRow[]>(key, (list) => (list ? [...list, ...rows] : list));
      const copy = rows[0];
      if (copy) {
        const copyKey = `${project.key}-${copy.number}`;
        toast({ message: t.detail.duplicated(copyKey), tone: "success" });
        onOpenKey(copyKey);
      }
    } catch (e) {
      failed(e);
    }
  };

  const openMove = () => {
    setMode("move");
    if (targets) return;
    void moveTargetsAction({ workspaceId }).then((r) => (r.ok ? setTargets(r.data.filter((p) => p.id !== project.id)) : failed(new Error(r.error))));
  };

  const move = async () => {
    const target = targets?.find((p) => p.id === spaceId);
    if (!target) return;
    setBusy(true);
    try {
      const row = await send<TicketRow>("POST", `${url}/${ticket.id}/move`, { projectId: target.id, listId: listId || null });
      const newKey = `${target.key}-${row.number}`;
      setMode(null);
      dropFromList();
      onClose();
      toast({ message: t.detail.moved(ticketKey, newKey), tone: "success", action: { label: t.detail.openMoved, onClick: () => router.push(`/${slug}/p/${target.key}?t=${newKey}`) } });
      router.refresh();
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await send<{ deleted: string[] }>("DELETE", url, { ticketIds: [ticket.id] });
      setMode(null);
      dropFromList();
      onClose();
      toast({ message: t.detail.deleted(ticketKey), tone: "success" });
      router.refresh();
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const target = targets?.find((p) => p.id === spaceId);
  return (
    <>
      <Dropdown
        align="end"
        trigger={<More />}
        triggerLabel={t.detail.moreActions(ticketKey)}
        triggerClassName="flex size-7 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:bg-hover hover:text-text aria-expanded:bg-hover"
        items={[
          { label: t.detail.duplicate, onSelect: () => void duplicate() },
          { label: t.detail.moveToSpace, onSelect: openMove },
          { label: t.detail.delete, onSelect: () => setMode("delete"), danger: true },
        ]}
      />
      <Dialog open={mode === "move"} onClose={() => setMode(null)} title={t.detail.moveTitle(ticketKey)}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void move();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t.detail.targetSpace}
            <select
              required
              value={spaceId}
              onChange={(e) => {
                setSpaceId(e.target.value);
                setListId("");
              }}
              className={field}
            >
              <option value="">{targets ? t.detail.chooseSpace : t.detail.loading}</option>
              {(targets ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          {target && target.lists.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm">
              {t.lists.list}
              <select value={listId} onChange={(e) => setListId(e.target.value)} className={field}>
                <option value="">{t.lists.noList}</option>
                {target.lists.map((l) => (
                  <option key={l.id} value={l.id}>{l.folder ? `${l.folder} / ${l.name}` : l.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <p className="text-xs text-muted">{t.detail.moveHint}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode(null)}>{t.detail.cancel}</Button>
            <Button type="submit" variant="primary" disabled={!target || busy}>{t.detail.move}</Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={mode === "delete"} onClose={() => setMode(null)} title={t.detail.deleteTitle(ticketKey)}>
        <p className="text-sm">{t.detail.deleteHint}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setMode(null)}>{t.detail.cancel}</Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>{t.detail.delete}</Button>
        </div>
      </Dialog>
    </>
  );
}
