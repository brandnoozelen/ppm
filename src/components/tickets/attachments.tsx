"use client";

// Attachments of a ticket (ADR 012): any allowed file up to MAX_FILE_BYTES, images as preview
// tiles, all other files as download tiles with type, name and size. Upload by button or drop;
// the file goes as the raw request body (streamed to disk on the server).

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { AttachmentRow } from "@/db/queries/ticket-parts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Close, Plus } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { ACCEPTED_EXTENSIONS, extensionOf, formatBytes, isPreviewable } from "@/lib/file-types";
import { useLocale, useT } from "@/lib/i18n/client";
import { intlLocale } from "@/lib/i18n/locale";
import { MAX_ATTACHMENTS_PER_TICKET, MAX_FILE_BYTES } from "@/lib/limits";
import { useProjectInfo } from "./context";
import { sectionHeading } from "./hierarchy-parts";
import { partsKey, type usePartActions } from "./use-parts";
import { ticketsKey } from "./use-tickets";
import deDetail from "@/lib/i18n/de/detail";
import deExplorer from "@/lib/i18n/de/explorer";

const MESSAGES = { detail: deDetail, explorer: deExplorer };
type Actions = ReturnType<typeof usePartActions>;

type Props = { workspaceId: string; ticketId: string; attachments: AttachmentRow[]; manageAll: boolean; actions: Actions };

export function Attachments({ workspaceId, ticketId, attachments, manageAll, actions }: Props) {
  const t = useT(MESSAGES);
  const locale = intlLocale(useLocale());
  const { currentUserId, project } = useProjectInfo();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<AttachmentRow | null>(null);
  const full = attachments.length >= MAX_ATTACHMENTS_PER_TICKET;
  const url = (a: AttachmentRow, download = false) => `/api/w/${workspaceId}/attachments/${a.key}${download ? "?download=1" : ""}`;
  const size = (bytes: number) => formatBytes(bytes, locale);
  const uploadUrl = `/api/w/${workspaceId}/tickets/${ticketId}/attachments`;

  async function upload(files: File[]) {
    let count = attachments.length;
    for (const file of files) {
      if (count >= MAX_ATTACHMENTS_PER_TICKET) break;
      if (file.size > MAX_FILE_BYTES) {
        toast({ message: t.detail.fileTooLarge(file.name, size(MAX_FILE_BYTES)), tone: "error" });
        continue;
      }
      setBusy(t.detail.uploading(file.name));
      const res = await fetch(uploadUrl, {
        method: "POST",
        body: file,
        headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      }).catch(() => null);
      if (res?.ok) count++;
      else {
        const err = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast({ message: `${file.name}: ${err?.error?.message ?? t.explorer.saveFailed}`, tone: "error" });
      }
    }
    setBusy(null);
    void qc.invalidateQueries({ queryKey: partsKey(ticketId) });
    void qc.invalidateQueries({ queryKey: ticketsKey(project.id) });
  }

  const removeButton = (a: AttachmentRow) =>
    manageAll || a.uploadedBy === currentUserId ? (
      <button
        type="button"
        onClick={() => actions.removeAttachment.mutate(a.id)}
        aria-label={t.detail.removeAttachment(a.fileName)}
        className="absolute top-1 right-1 rounded-full bg-surface/90 p-1 text-muted opacity-0 shadow-float group-hover:opacity-100 hover:text-text focus-visible:opacity-100"
      >
        <Close size={12} />
      </button>
    ) : null;

  return (
    <section
      aria-labelledby="attachments-heading"
      className={cn("flex flex-col gap-2 rounded-[var(--radius-badge)]", dragOver && "ring-2 ring-accent")}
      data-drop-zone
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <div className="flex items-center justify-between">
        <h3 id="attachments-heading" className={sectionHeading}>{t.detail.attachments}</h3>
        <span className="text-xs text-muted tabular-nums">{attachments.length}/{MAX_ATTACHMENTS_PER_TICKET}</span>
      </div>
      {attachments.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2">
          {attachments.map((a) => (
            <li key={a.id} className="group relative min-w-0">
              {isPreviewable(a.mime) ? (
                <button type="button" onClick={() => setPreview(a)} aria-label={t.detail.openImage(a.fileName)} className="block w-full overflow-hidden rounded-[var(--radius-field)] border border-border-subtle bg-hover">
                  {/* eslint-disable-next-line @next/next/no-img-element -- member-only API route, no optimizer */}
                  <img src={url(a)} alt={a.fileName} loading="lazy" width={a.width ?? undefined} height={a.height ?? undefined} className="aspect-square w-full object-cover" />
                </button>
              ) : (
                <a
                  href={url(a, true)}
                  download={a.fileName}
                  aria-label={t.detail.downloadFile(a.fileName, size(a.bytes))}
                  className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-[var(--radius-field)] border border-border-subtle bg-hover p-2 text-center hover:border-border"
                >
                  <span className="rounded-[var(--radius-badge)] bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-secondary uppercase">{extensionOf(a.fileName) || "?"}</span>
                  <span className="line-clamp-2 text-xs break-all text-text">{a.fileName}</span>
                </a>
              )}
              {removeButton(a)}
              <p className="mt-0.5 truncate text-[11px] text-muted" title={a.fileName}>{a.fileName} · {size(a.bytes)}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-2">
        <input
          ref={input}
          type="file"
          accept={ACCEPTED_EXTENSIONS.join(",")}
          multiple
          className="sr-only"
          id={`upload-${ticketId}`}
          data-upload-url={uploadUrl}
          onChange={(e) => {
            void upload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <Button size="sm" disabled={full || Boolean(busy)} onClick={() => input.current?.click()}>
          <Plus size={14} /> {t.detail.addFile}
        </Button>
        <span className="text-xs text-muted" aria-live="polite">{busy ?? t.detail.fileHint(size(MAX_FILE_BYTES))}</span>
      </div>
      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.fileName ?? ""} className="w-[min(64rem,calc(100vw-2rem))]">
        {preview ? (
          <figure className="flex flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- member-only API route */}
            <img src={url(preview)} alt={preview.fileName} className="max-h-[70vh] w-auto rounded-[var(--radius-badge)]" />
            <figcaption className="flex items-center gap-3 text-xs text-muted">
              {preview.width && preview.height ? `${preview.width}×${preview.height} · ` : ""}
              {size(preview.bytes)}
              <a href={url(preview, true)} download={preview.fileName} className="text-accent-strong underline underline-offset-2">{t.detail.download}</a>
            </figcaption>
          </figure>
        ) : null}
      </Dialog>
    </section>
  );
}
