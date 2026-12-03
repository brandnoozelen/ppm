"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { createGeminiClientAction, type ManagedClientState } from "./actions";
import deAi from "@/lib/i18n/de/ai";
import deClaude from "@/lib/i18n/de/claude";

const MESSAGES = { ai: deAi, claude: deClaude };

/** Admin button that creates the Gemini Enterprise client and shows ID and secret once. */
export function GeminiClientForm({ workspaceId }: { workspaceId: string }) {
  const t = useT(MESSAGES);
  const [state, action, pending] = useActionState<ManagedClientState, FormData>(createGeminiClientAction, {});
  return (
    <div className="flex flex-col gap-2">
      <form action={action}>
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? t.ai.gemini.creating : t.ai.gemini.create}
        </Button>
      </form>
      {state.error ? (
        <p role="alert" className="text-xs text-prio-urgent-ink">
          {state.error}
        </p>
      ) : null}
      {state.clientId && state.clientSecret ? (
        <div role="status" className="flex flex-col gap-2 rounded-[var(--radius-badge)] border border-status-done-ink p-3">
          <p className="text-[13px]">{t.ai.gemini.createdOnce}</p>
          <CopyField id="gemini-client-id" label={t.ai.gemini.clientId} value={state.clientId} />
          <CopyField id="gemini-client-secret" label={t.ai.gemini.clientSecret} value={state.clientSecret} />
        </div>
      ) : null}
    </div>
  );
}

function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const t = useT(MESSAGES);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} readOnly value={value} onFocus={(e) => e.currentTarget.select()} className="h-9 min-w-0 flex-1 rounded-[var(--radius-badge)] border border-border bg-bg px-2 font-mono text-[13px]" />
        <Button type="button" size="sm" aria-label={`${label}: ${t.claude.copy}`} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}>
          {copied ? t.claude.copied : t.claude.copy}
        </Button>
      </div>
    </div>
  );
}

/** Delete button of one client, after a confirmation (all its connections end). */
export function DeleteGeminiClient({ workspaceId, clientId, name, action }: { workspaceId: string; clientId: string; name: string; action: (formData: FormData) => Promise<void> }) {
  const t = useT(MESSAGES);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(t.ai.gemini.removeConfirm)) e.preventDefault();
      }}
    >
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="clientId" value={clientId} />
      <Button type="submit" variant="ghost" size="sm" aria-label={t.ai.gemini.removeLabel(name)}>
        {t.ai.gemini.remove}
      </Button>
    </form>
  );
}
