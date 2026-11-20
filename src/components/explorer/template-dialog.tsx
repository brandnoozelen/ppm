"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createFromTemplateAction, templateContentAction } from "@/app/(app)/[workspace]/list-actions";
import type { TemplateContent } from "@/db/queries/templates";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { MAX_LIST_NAME } from "@/lib/limits";
import { dueFromTiming } from "@/lib/timing";
import deCommon from "@/lib/i18n/de/common";
import deTiming from "@/lib/i18n/de/timing";

// "Ordner aus Vorlage" (ADR 022) – loaded on demand from the sidebar. Step 1: template, space, name.
// Step 2: the key dates; every task's date follows from them by its rule and can be changed (or the
// task left out) before anything is created.

const MESSAGES = { common: deCommon, timing: deTiming };

type Space = { id: string; name: string; key: string };
type Template = { id: string; name: string; projectId: string };

export function TemplateDialog({ open, workspaceId, slug, projectId, spaces, templates, onClose }: { open: boolean; workspaceId: string; slug: string; projectId: string; spaces: Space[]; templates: Template[]; onClose: () => void }) {
  const t = useT(MESSAGES);
  return (
    <Dialog open={open} onClose={onClose} title={t.timing.title} placement="wide">
      {open ? <TemplateForm workspaceId={workspaceId} slug={slug} projectId={projectId} spaces={spaces} templates={templates} onClose={onClose} /> : null}
    </Dialog>
  );
}

function TemplateForm({ workspaceId, slug, projectId, spaces, templates, onClose }: { workspaceId: string; slug: string; projectId: string; spaces: Space[]; templates: Template[]; onClose: () => void }) {
  const t = useT(MESSAGES);
  const toast = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [space, setSpace] = useState(projectId);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<TemplateContent | null>(null);
  // Dates people set: key dates and single tasks ("von Hand"); undefined = by rule.
  const [dates, setDates] = useState<Record<string, string | null>>({});
  const [skipped, setSkipped] = useState<Set<string>>(new Set());

  if (!templates.length) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-secondary">{t.timing.noTemplates}</p>
        <div className="flex justify-end">
          <Button onClick={onClose}>{t.common.close}</Button>
        </div>
      </div>
    );
  }

  if (!content) {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setError(t.timing.errors.invalid_name);
          startTransition(async () => {
            const r = await templateContentAction({ workspaceId, folderId: templateId });
            if (!r.ok) return setError(r.error || t.timing.errors.not_found);
            setContent(r.data);
            setDates({});
            setSkipped(new Set());
          });
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{t.timing.template}</span>
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="h-9 rounded-[var(--radius-field)] border border-border bg-content px-2">
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name}
                {spaces.find((s) => s.id === tpl.projectId) ? ` · ${spaces.find((s) => s.id === tpl.projectId)!.name}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{t.timing.space}</span>
          <select value={space} onChange={(e) => setSpace(e.target.value)} className="h-9 rounded-[var(--radius-field)] border border-border bg-content px-2">
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <Input name="name" label={t.timing.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_LIST_NAME} autoFocus required error={error ?? undefined} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t.timing.loading : t.timing.next}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <Preview
      content={content}
      dates={dates}
      setDates={setDates}
      skipped={skipped}
      setSkipped={setSkipped}
      pending={pending}
      error={error}
      onBack={() => {
        setContent(null);
        setError(null);
      }}
      onCreate={(tasks) =>
        startTransition(async () => {
          const r = await createFromTemplateAction({ workspaceId, templateId, projectId: space, name, tasks });
          if (!r.ok) return setError(r.error);
          toast({ message: t.timing.created(name.trim(), r.created ?? 0), tone: "success" });
          onClose();
          const key = spaces.find((s) => s.id === space)?.key;
          if (key) router.push(`/${slug}/p/${key}`);
        })
      }
    />
  );
}

function Preview({
  content,
  dates,
  setDates,
  skipped,
  setSkipped,
  pending,
  error,
  onBack,
  onCreate,
}: {
  content: TemplateContent;
  dates: Record<string, string | null>;
  setDates: (fn: (d: Record<string, string | null>) => Record<string, string | null>) => void;
  skipped: Set<string>;
  setSkipped: (s: Set<string>) => void;
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onCreate: (tasks: Record<string, string | null>) => void;
}) {
  const t = useT(MESSAGES);
  const byId = useMemo(() => new Map(content.tasks.map((x) => [x.id, x])), [content]);
  // Key dates: tasks others hang on.
  const anchors = useMemo(() => content.tasks.filter((x) => content.tasks.some((y) => y.timingAnchorId === x.id)), [content]);
  const anchorIds = new Set(anchors.map((a) => a.id));
  const dateOf = (id: string, seen = new Set<string>()): string | null => {
    if (id in dates) return dates[id] ?? null;
    const task = byId.get(id)!;
    const anchor = task.timingAnchorId ? byId.get(task.timingAnchorId) : undefined;
    if (!anchor || seen.has(id)) return task.dueDate;
    seen.add(id);
    return dueFromTiming(dateOf(anchor.id, seen), task.timingRule, anchor.title) ?? task.dueDate;
  };
  // A subtask goes with its parent.
  const isSkipped = (id: string): boolean => skipped.has(id) || (() => {
    const p = byId.get(id)?.parentId;
    return p ? byId.has(p) && isSkipped(p) : false;
  })();
  const chosen = content.tasks.filter((x) => !isSkipped(x.id));
  const depth = (id: string): number => {
    const p = byId.get(id)?.parentId;
    return p && byId.has(p) ? 1 + depth(p) : 0;
  };

  return (
    <div className="flex flex-col gap-5">
      {anchors.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t.timing.keyDates}</h3>
          <p className="text-xs text-muted">{t.timing.keyDatesHelp}</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
            {anchors.map((a) => (
              <label key={a.id} className="contents">
                <span className="truncate">{a.title}</span>
                <input
                  type="date"
                  value={dateOf(a.id) ?? ""}
                  onChange={(e) => setDates((d) => ({ ...d, [a.id]: e.target.value || null }))}
                  className="h-8 rounded-[var(--radius-badge)] border border-border bg-content px-1.5"
                />
              </label>
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t.timing.preview}</h3>
        <p className="text-xs text-muted">{t.timing.previewHelp(chosen.length, content.tasks.length)}</p>
        <div className="max-h-[50vh] overflow-y-auto rounded-[var(--radius-badge)] border border-border">
          {content.lists.map((l) => {
            const tasks = content.tasks.filter((x) => x.listId === l.id);
            if (!tasks.length) return null;
            return (
              <div key={l.id}>
                <h4 className="sticky top-0 border-b border-border bg-sidebar px-3 py-1.5 text-xs font-semibold text-secondary">{l.name}</h4>
                <ul>
                  {tasks.map((x) => {
                    const off = isSkipped(x.id);
                    const byHand = x.id in dates && !anchorIds.has(x.id);
                    return (
                      <li key={x.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle px-3 py-1.5 text-sm last:border-b-0", off && "opacity-50")}>
                        <input
                          type="checkbox"
                          checked={!off}
                          disabled={Boolean(x.parentId && byId.has(x.parentId) && isSkipped(x.parentId))}
                          aria-label={t.timing.include(x.title)}
                          onChange={(e) => {
                            const next = new Set(skipped);
                            if (e.target.checked) next.delete(x.id);
                            else next.add(x.id);
                            setSkipped(next);
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate" style={{ paddingLeft: depth(x.id) * 16 }}>
                          {x.title}
                        </span>
                        {x.timingRule ? <span className="text-xs text-muted">{x.timingRule}</span> : null}
                        <input
                          type="date"
                          value={dateOf(x.id) ?? ""}
                          disabled={off}
                          aria-label={t.timing.dueOf(x.title)}
                          onChange={(e) => setDates((d) => ({ ...d, [x.id]: e.target.value || null }))}
                          className="h-7 rounded-[var(--radius-badge)] bg-transparent px-1 text-sm hover:bg-hover"
                        />
                        <span className="w-16 text-right text-xs text-muted">{byHand ? t.timing.byHand : x.timingAnchorId && dateOf(x.id) ? t.timing.byRule : dateOf(x.id) ? "" : t.timing.noDate}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {error ? <p className="text-sm text-prio-urgent-ink" role="alert">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onBack}>{t.timing.back}</Button>
        <Button variant="primary" disabled={pending || !chosen.length} onClick={() => onCreate(Object.fromEntries(chosen.map((x) => [x.id, dateOf(x.id)])))}>
          {t.timing.create}
        </Button>
      </div>
    </div>
  );
}
