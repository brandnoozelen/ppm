"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Dropdown } from "@/components/ui/dropdown";
import { ChevronDown, ChevronRight, Folder, Grip, ListIcon, More, Plus } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { SortableItem, SortableList, type SortableRender } from "./dnd-bridge";
import { listDndId, sortByKey, spaceFolderDndId, type ListItem, type ProjectItem, type SpaceFolderItem } from "./model";
import deLists from "@/lib/i18n/de/lists";

// Folders and lists inside a space in the sidebar (ADR 018): Space → Ordner → Liste, as in ClickUp.
// A list opens the space filtered to that list (?list=<id>).

const MESSAGES = { lists: deLists };

export type SpaceTreeApi = {
  folders: SpaceFolderItem[];
  lists: ListItem[];
  expanded: string[];
  toggle: (id: string) => void;
  newFolder: (projectId: string) => void;
  newList: (projectId: string, folderId: string | null) => void;
  renameFolder: (folder: SpaceFolderItem) => void;
  renameList: (list: ListItem) => void;
  deleteFolder: (folder: SpaceFolderItem) => void;
  deleteList: (list: ListItem) => void;
  /** Folder templates (ADR 022). */
  fromTemplate: (projectId: string) => void;
  toggleTemplate: (folder: SpaceFolderItem) => void;
};

const SpaceTreeContext = createContext<SpaceTreeApi | null>(null);
export const SpaceTreeProvider = SpaceTreeContext.Provider;
export const useSpaceTree = () => useContext(SpaceTreeContext);

const rowClass = (active: boolean) =>
  cn("group flex h-8 items-center gap-1 rounded-[var(--radius-badge)] pr-1 pl-1", active ? "bg-content shadow-[inset_3px_0_0_var(--accent)]" : "hover:bg-hover");
const menuTrigger =
  "flex size-6 shrink-0 items-center justify-center rounded text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 hover:bg-hover";

/** Chevron in front of a space: opens its folders and lists. */
export function SpaceToggle({ project }: { project: ProjectItem }) {
  const t = useT(MESSAGES);
  const tree = useSpaceTree();
  if (!tree) return null;
  const open = tree.expanded.includes(project.id);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={`space-${project.id}`}
      aria-label={open ? t.lists.collapse(project.name) : t.lists.expand(project.name)}
      onClick={() => tree.toggle(project.id)}
      className="flex size-5 shrink-0 items-center justify-center rounded text-muted hover:bg-hover hover:text-text"
    >
      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
    </button>
  );
}

/** Folders and lists of an opened space. */
export function SpaceChildren({ project }: { project: ProjectItem }) {
  const t = useT(MESSAGES);
  const tree = useSpaceTree();
  if (!tree || !tree.expanded.includes(project.id)) return null;
  const folders = sortByKey(tree.folders.filter((f) => f.projectId === project.id));
  const loose = sortByKey(tree.lists.filter((l) => l.projectId === project.id && !l.folderId));
  return (
    <ul id={`space-${project.id}`} className="ml-4 border-l border-border pl-1">
      <SortableList ids={folders.map((f) => spaceFolderDndId(f.id))}>
        {folders.map((f) => (
          <FolderNode key={f.id} folder={f} project={project} />
        ))}
      </SortableList>
      <SortableList ids={loose.map((l) => listDndId(l.id))}>
        {loose.map((l) => (
          <ListNode key={l.id} list={l} project={project} />
        ))}
      </SortableList>
      {folders.length === 0 && loose.length === 0 ? <li className="px-2 py-1 text-xs text-muted">{t.lists.empty}</li> : null}
      <li>
        <button type="button" onClick={() => tree.newList(project.id, null)} className="flex h-7 w-full items-center gap-1.5 rounded-[var(--radius-badge)] px-2 text-xs whitespace-nowrap text-secondary hover:bg-hover hover:text-text">
          <Plus size={12} /> {t.lists.newList}
        </button>
      </li>
      <li>
        <button type="button" onClick={() => tree.newFolder(project.id)} className="flex h-7 w-full items-center gap-1.5 rounded-[var(--radius-badge)] px-2 text-xs whitespace-nowrap text-secondary hover:bg-hover hover:text-text">
          <Plus size={12} /> {t.lists.newFolder}
        </button>
      </li>
    </ul>
  );
}

function FolderNode({ folder, project }: { folder: SpaceFolderItem; project: ProjectItem }) {
  const t = useT(MESSAGES);
  const tree = useSpaceTree()!;
  const { canAdmin } = useShell();
  const open = tree.expanded.includes(folder.id);
  const lists = sortByKey(tree.lists.filter((l) => l.folderId === folder.id));
  const openCount = lists.reduce((n, l) => n + l.openCount, 0);
  return (
    <SortableItem id={spaceFolderDndId(folder.id)}>
      {(s) => (
    <li ref={s.setNodeRef} style={s.style} className={cn(s.isDragging && "relative z-10 opacity-60")}>
      <div className={rowClass(false)}>
        {dragGrip(s, t.lists.dragFolder(folder.name))}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`space-folder-${folder.id}`}
          onClick={() => tree.toggle(folder.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left text-sm text-secondary hover:text-text"
        >
          {open ? <ChevronDown size={14} className="shrink-0 text-muted" /> : <ChevronRight size={14} className="shrink-0 text-muted" />}
          <Folder size={14} className="shrink-0 text-muted" />
          <span className="truncate">{folder.name}</span>
          {folder.isTemplate ? <span className="shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4 text-muted">{t.lists.templateBadge}</span> : null}
          {!open && openCount > 0 ? <span className="ml-auto text-xs text-muted tabular-nums">{openCount}</span> : null}
        </button>
        <Dropdown
          align="end"
          trigger={<More />}
          triggerLabel={t.lists.folderMenu(folder.name)}
          triggerClassName={menuTrigger}
          items={[
            { label: t.lists.newListInFolder, onSelect: () => tree.newList(project.id, folder.id) },
            { label: t.lists.renameFolder, onSelect: () => tree.renameFolder(folder) },
            { label: folder.isTemplate ? t.lists.unmarkTemplate : t.lists.markTemplate, onSelect: () => tree.toggleTemplate(folder) },
            ...(canAdmin ? [{ label: t.lists.deleteFolder, onSelect: () => tree.deleteFolder(folder), danger: true }] : []),
          ]}
        />
      </div>
      {open ? (
        <ul id={`space-folder-${folder.id}`} className="ml-4 border-l border-border pl-1">
          <SortableList ids={lists.map((l) => listDndId(l.id))}>
            {lists.map((l) => (
              <ListNode key={l.id} list={l} project={project} />
            ))}
          </SortableList>
          {lists.length === 0 ? <li className="px-2 py-1 text-xs text-muted">{t.lists.emptyFolder}</li> : null}
        </ul>
      ) : null}
    </li>
      )}
    </SortableItem>
  );
}

/** Drag handle (Sprint 11c): pointer, or the keyboard (Space, arrows, Space) via dnd-kit. */
function dragGrip(s: SortableRender, label: string) {
  return (
    <button
      ref={s.setActivatorNodeRef}
      type="button"
      aria-label={label}
      className="flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      {...s.handleProps}
    >
      <Grip size={12} />
    </button>
  );
}

function ListNode({ list, project }: { list: ListItem; project: ProjectItem }) {
  const t = useT(MESSAGES);
  const tree = useSpaceTree()!;
  const { slug, canAdmin, defaultView } = useShell();
  const pathname = usePathname();
  const params = useSearchParams();
  const base = `/${slug}/p/${project.key}`;
  const active = pathname === base && params.get("list") === list.id;
  const href = `${base}?list=${list.id}${defaultView === "board" ? "&view=board" : ""}`;
  return (
    <SortableItem id={listDndId(list.id)}>
      {(s) => (
    <li ref={s.setNodeRef} style={s.style} className={cn(s.isDragging && "relative z-10 opacity-60")}>
      <div className={rowClass(active)}>
        {dragGrip(s, t.lists.dragList(list.name))}
        <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-1 text-sm", active ? "font-semibold text-accent-strong" : "text-secondary hover:text-text")}>
          <ListIcon size={14} className="shrink-0 text-muted" />
          <span className="truncate">{list.name}</span>
          {list.openCount > 0 ? <span className="ml-auto text-xs font-normal text-muted tabular-nums">{list.openCount}</span> : null}
        </Link>
        <Dropdown
          align="end"
          trigger={<More />}
          triggerLabel={t.lists.listMenu(list.name)}
          triggerClassName={menuTrigger}
          items={[
            { label: t.lists.renameList, onSelect: () => tree.renameList(list) },
            ...(canAdmin ? [{ label: t.lists.deleteList, onSelect: () => tree.deleteList(list), danger: true }] : []),
          ]}
        />
      </div>
    </li>
      )}
    </SortableItem>
  );
}
