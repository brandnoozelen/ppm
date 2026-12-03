"use client";

// Upload of files to a task (ADR 012) for the comment field and the description (feedback
// 2026-12-03: drag & drop and paste). The file goes as the raw request body, the server checks type
// and size again; the new rows come back so the caller can link or reference them.

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { AttachmentRow } from "@/db/queries/ticket-parts";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/lib/i18n/client";
import { MAX_FILE_BYTES } from "@/lib/limits";
import { useProjectInfo } from "./context";
import { partsKey } from "./use-parts";
import { ticketsKey } from "./use-tickets";
import deDetail from "@/lib/i18n/de/detail";

const MESSAGES = { detail: deDetail };

export const attachmentUrl = (workspaceId: string, key: string) => `/api/w/${workspaceId}/attachments/${key}`;

/** Files of a drag or paste event (empty for text, links …). */
export function filesOf(data: DataTransfer | null): File[] {
  return data ? [...data.files] : [];
}

/**
 * Files of a paste (a screenshot, a copied file). Copying text from Word or Excel puts a picture of
 * it on the clipboard as well – then the text wins and nothing is uploaded.
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  if (!data || data.getData("text/plain").trim()) return [];
  return filesOf(data);
}

/** True while something with files is dragged over (text drags stay with the browser). */
export function dragsFiles(data: DataTransfer | null): boolean {
  return Boolean(data?.types.includes("Files"));
}

export function useTicketUpload(ticketId: string) {
  const t = useT(MESSAGES);
  const { workspaceId, project } = useProjectInfo();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const upload = useCallback(
    async (files: File[]): Promise<AttachmentRow[]> => {
      if (files.length === 0) return [];
      setBusy(true);
      const done: AttachmentRow[] = [];
      for (const file of files) {
        if (file.size > MAX_FILE_BYTES) {
          toast({ message: t.detail.fileTooLarge(file.name, `${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB`), tone: "error" });
          continue;
        }
        const res = await fetch(`/api/w/${workspaceId}/tickets/${ticketId}/attachments`, {
          method: "POST",
          body: file,
          headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name || "Bild.png") },
        }).catch(() => null);
        if (res?.ok) done.push((await res.json()) as AttachmentRow);
        else {
          const err = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
          toast({ message: `${file.name}: ${err?.error?.message ?? t.detail.actionFailed}`, tone: "error" });
        }
      }
      setBusy(false);
      if (done.length) {
        void qc.invalidateQueries({ queryKey: partsKey(ticketId) });
        void qc.invalidateQueries({ queryKey: ticketsKey(project.id) });
      }
      return done;
    },
    [qc, project.id, t, ticketId, toast, workspaceId],
  );

  return { busy, upload };
}
