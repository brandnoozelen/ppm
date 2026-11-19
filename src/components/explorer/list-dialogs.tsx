"use client";

import { useState, useTransition } from "react";
import type { ListResult } from "@/app/(app)/[workspace]/list-actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { MAX_LIST_NAME } from "@/lib/limits";
import deCommon from "@/lib/i18n/de/common";
import deListForms from "@/lib/i18n/de/listForms";
import deLists from "@/lib/i18n/de/lists";

// Dialogs for folders and lists inside a space (ADR 018) – loaded on demand from the sidebar, so the
// space page stays within the JS budget.

const MESSAGES = { common: deCommon, listForms: deListForms, lists: deLists };

/** Name of a new or renamed folder/list. `submit` runs the server action; the dialog closes on success. */
export function NameDialog({ open, title, field, initial, submit, onClose }: { open: boolean; title: string; field: "folder" | "list"; initial: string; submit: (name: string) => Promise<ListResult>; onClose: () => void }) {
  const t = useT(MESSAGES);
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {open ? <NameForm label={field === "folder" ? t.listForms.folderName : t.listForms.listName} initial={initial} submit={submit} onClose={onClose} /> : null}
    </Dialog>
  );
}

function NameForm({ label, initial, submit, onClose }: { label: string; initial: string; submit: (name: string) => Promise<ListResult>; onClose: () => void }) {
  const t = useT(MESSAGES);
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setError(t.listForms.errors.invalid_name);
        startTransition(async () => {
          const r = await submit(name);
          if (r.ok) onClose();
          else setError(r.error);
        });
      }}
    >
      <Input name="name" label={label} value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_LIST_NAME} autoFocus required error={error ?? undefined} />
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t.common.cancel}</Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {initial ? t.common.save : t.common.create}
        </Button>
      </div>
    </form>
  );
}

/** "Wirklich löschen?" – deleting a folder or list keeps everything inside, but the order is gone. */
export function ConfirmDialog({ open, kind, name, onConfirm, onClose }: { open: boolean; kind: "folder" | "list"; name: string; onConfirm: () => void; onClose: () => void }) {
  const t = useT(MESSAGES);
  const title = kind === "folder" ? t.lists.deleteFolder : t.lists.deleteList;
  const text = kind === "folder" ? t.listForms.confirmDeleteFolder(name) : t.listForms.confirmDeleteList(name);
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <p className="text-sm text-secondary">{text}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>{t.common.cancel}</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {title}
        </Button>
      </div>
    </Dialog>
  );
}
