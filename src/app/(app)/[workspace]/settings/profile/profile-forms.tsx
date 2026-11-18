"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { MAX_AVATAR_BYTES, MAX_NAME } from "@/lib/limits";
import { removeAvatarAction, setAvatarAction, updateNameAction, type ProfileState } from "./actions";
import deProfile from "@/lib/i18n/de/profile";

const MESSAGES = { profile: deProfile };

function Status({ state }: { state: ProfileState }) {
  return (
    <span role={state.error ? "alert" : "status"} className={cn("text-xs", state.error ? "text-prio-urgent-ink" : "text-status-done-ink")}>
      {state.error ?? state.success ?? ""}
    </span>
  );
}

export function NameForm({ workspaceId, name }: { workspaceId: string; name: string }) {
  const t = useT(MESSAGES);
  const [state, action, pending] = useActionState<ProfileState, FormData>(updateNameAction, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <Input name="name" label={t.profile.name} defaultValue={name} maxLength={MAX_NAME} autoComplete="name" required className="min-w-56 flex-1" />
      <Button type="submit" variant="primary" disabled={pending}>{t.profile.save}</Button>
      <div className="basis-full"><Status state={state} /></div>
    </form>
  );
}

export function AvatarForm({ workspaceId, user }: { workspaceId: string; user: { id: string; name: string; image: string | null } }) {
  const t = useT(MESSAGES);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ProfileState>({});
  const [busy, startTransition] = useTransition();

  const upload = (file: File) =>
    startTransition(async () => {
      if (file.size > MAX_AVATAR_BYTES) return setState({ error: t.profile.errors.too_large });
      const res = await fetch(`/api/w/${workspaceId}/me/avatar`, { method: "POST", body: file, headers: { "content-type": "application/octet-stream" } }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
      if (!res?.ok || !body?.url) return setState({ error: body?.error?.message ?? t.profile.errors.failed });
      setState(await setAvatarAction({ workspaceId, url: body.url }));
      router.refresh();
    });

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar user={user} size="xl" />
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            id="avatar-upload"
            aria-label={t.profile.upload}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload(file);
              e.target.value = "";
            }}
          />
          <Button type="button" variant="primary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? t.profile.uploading : user.image ? t.profile.replace : t.profile.upload}
          </Button>
          {user.image ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                startTransition(async () => {
                  setState(await removeAvatarAction({ workspaceId }));
                  router.refresh();
                })
              }
            >
              {t.profile.remove}
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted">{t.profile.pictureHint}</p>
        <Status state={state} />
      </div>
    </div>
  );
}
