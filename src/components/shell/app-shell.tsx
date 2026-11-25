"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { savePrefsAction } from "@/app/(app)/[workspace]/actions";
import { Explorer, type ExplorerData } from "@/components/explorer/explorer";
import { Avatar } from "@/components/ui/avatar";
import { Dialog } from "@/components/ui/dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { Chart, CheckSquare, Home, InboxIcon, Lock, Menu, Search, Sidebar as SidebarIcon } from "@/components/ui/icons";
import { clampPanelWidth, type TicketView } from "@/lib/ticket-view";
import { clampSidebarWidth, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_STEP } from "@/lib/sidebar-width";
import { ToastProvider } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { LanguageToggle } from "@/components/language-toggle";
import { useLocale, useT } from "@/lib/i18n/client";
import { PrefsProvider } from "./prefs-context";
import { Rail, usePersonalMenu, type PersonalMenuOptions } from "./rail";
import { DesktopNotifier } from "./desktop-notifier";
import type { ListColumn } from "@/components/tickets/list-columns";
import { QueryProvider } from "./query-provider";
import { projectHref, ShellProvider, useShell, type ShellInfo } from "./shell-context";
import deCommand from "@/lib/i18n/de/command";
import deCommon from "@/lib/i18n/de/common";
import deExplorer from "@/lib/i18n/de/explorer";
import deInbox from "@/lib/i18n/de/inbox";
import deLegal from "@/lib/i18n/de/legal";
import deMe from "@/lib/i18n/de/me";
import deShell from "@/lib/i18n/de/shell";

const MESSAGES = { command: deCommand, common: deCommon, explorer: deExplorer, inbox: deInbox, legal: deLegal, me: deMe, shell: deShell };

type Props = {
  shell: ShellInfo;
  user: { id: string; name: string; email: string; image?: string | null };
  explorer: ExplorerData;
  initialCollapsed: boolean;
  initialConfetti: boolean;
  initialHiddenColumns: ListColumn[];
  initialTicketView: TicketView;
  initialTicketPanelWidth: number;
  initialSidebarWidth: number;
  unread: number;
  /** Browser notifications switched on (ADR 015). */
  desktopNotifications: boolean;
  children: ReactNode;
};

// Loaded on first use – kept out of every page's initial JS (budget ≤ 200 KB gzip).
const CommandPalette = dynamic(() => import("./command-palette").then((m) => m.CommandPalette));
const ShortcutHelp = dynamic(() => import("./command-palette").then((m) => m.ShortcutHelp));

const noopSubscribe = () => () => {};
/** "⌘B" on Apple devices, "Strg+B" (en: "Ctrl+B") elsewhere – resolved after hydration. */
function useShortcutLabel() {
  const other = `${useT(MESSAGES).common.ctrlKey}+B`;
  return useSyncExternalStore(
    noopSubscribe,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘B" : other),
    () => other,
  );
}

export function AppShell({ shell, user, explorer, initialCollapsed, initialConfetti, initialHiddenColumns, initialTicketView, initialTicketPanelWidth, initialSidebarWidth, unread, desktopNotifications, children }: Props) {
  const t = useT(MESSAGES);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [, startTransition] = useTransition();
  const [confetti, setConfettiState] = useState(initialConfetti);
  const setConfetti = useCallback(
    (on: boolean) => {
      setConfettiState(on);
      startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, confetti: on }));
    },
    [shell.workspaceId],
  );
  const [hiddenColumns, setHiddenColumnsState] = useState(initialHiddenColumns);
  const setHiddenColumns = useCallback(
    (columns: ListColumn[]) => {
      setHiddenColumnsState(columns);
      startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, hiddenColumns: columns }));
    },
    [shell.workspaceId],
  );
  const [ticketView, setTicketViewState] = useState(initialTicketView);
  const setTicketView = useCallback(
    (view: TicketView) => {
      setTicketViewState(view);
      startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, ticketView: view }));
    },
    [shell.workspaceId],
  );
  const [ticketPanelWidth, setTicketPanelWidthState] = useState(initialTicketPanelWidth);
  const setTicketPanelWidth = useCallback(
    (px: number) => {
      const width = clampPanelWidth(px);
      setTicketPanelWidthState(width);
      startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, ticketPanelWidth: width }));
    },
    [shell.workspaceId],
  );
  // Sidebar width: dragged at its right edge or set with the arrow keys, saved when let go.
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const saveSidebarWidth = useCallback(
    (px: number) => {
      const width = clampSidebarWidth(px, window.innerWidth);
      setSidebarWidth(width);
      startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, sidebarWidth: width }));
    },
    [shell.workspaceId],
  );
  const startSidebarDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    const left = handle.parentElement!.getBoundingClientRect().left;
    handle.setPointerCapture(e.pointerId);
    setResizing(true);
    let current = sidebarWidth;
    const move = (ev: PointerEvent) => {
      current = clampSidebarWidth(ev.clientX - left, window.innerWidth);
      setSidebarWidth(current);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setResizing(false);
      saveSidebarWidth(current);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  const onSidebarHandleKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: SIDEBAR_STEP, ArrowLeft: -SIDEBAR_STEP } as Record<string, number>;
    if (e.key in by) {
      e.preventDefault();
      saveSidebarWidth(sidebarWidth + by[e.key]!);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      saveSidebarWidth(e.key === "Home" ? SIDEBAR_MIN : SIDEBAR_MAX);
    }
  };
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();

  // Close the mobile drawer after navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setDrawer(false);
  }

  // Persist the collapsed state when it changes – compared with the last saved value, so mounting
  // (and React's dev double-invocation) never triggers a write.
  const savedCollapsed = useRef(initialCollapsed);
  useEffect(() => {
    if (collapsed === savedCollapsed.current) return;
    savedCollapsed.current = collapsed;
    startTransition(() => void savePrefsAction({ workspaceId: shell.workspaceId, sidebarCollapsed: collapsed }));
  }, [collapsed, shell.workspaceId]);

  const toggle = useCallback(() => setCollapsed((c) => !c), []);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const menuOptions = { confetti, onToggleConfetti: () => setConfetti(!confetti), onShowHelp: () => setHelpOpen(true) };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === "b") {
        e.preventDefault();
        toggle();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && key === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      const el = e.target instanceof HTMLElement ? e.target : null;
      const typing = el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.closest("dialog,[role=menu]"));
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === "?") {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  return (
    <ShellProvider value={shell}>
      <QueryProvider>
      <PrefsProvider value={{ confetti, setConfetti, hiddenColumns, setHiddenColumns, ticketView, setTicketView, ticketPanelWidth, setTicketPanelWidth }}>
      <ToastProvider>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:p-2">
          {t.common.skipToContent}
        </a>
        <DesktopNotifier workspaceId={shell.workspaceId} workspaceName={shell.workspaceName} enabled={desktopNotifications} />
        <div className="flex h-dvh">
          <Rail user={user} menuOptions={menuOptions} />
          <aside
            aria-label={t.shell.sidebar}
            data-collapsed={collapsed}
            style={collapsed ? undefined : { width: sidebarWidth }}
            className={cn(
              "relative hidden shrink-0 flex-col border-r border-border bg-sidebar md:flex",
              !resizing && "transition-[width] duration-micro ease-out-quick",
              collapsed && "w-14",
            )}
          >
            <SidebarContent collapsed={collapsed} explorer={explorer} unread={unread} onToggle={toggle} />
            {collapsed ? null : (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t.shell.sidebarWidth}
                aria-valuemin={SIDEBAR_MIN}
                aria-valuemax={SIDEBAR_MAX}
                aria-valuenow={sidebarWidth}
                tabIndex={0}
                onPointerDown={startSidebarDrag}
                onKeyDown={onSidebarHandleKey}
                className="absolute top-0 -right-1.5 bottom-0 z-10 w-3 cursor-col-resize touch-none focus-visible:outline-2 focus-visible:outline-accent after:absolute after:inset-y-0 after:left-1.5 after:w-px after:bg-transparent hover:after:bg-accent focus-visible:after:bg-accent"
              />
            )}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar
              user={user}
              explorer={explorer}
              onOpenDrawer={() => setDrawer(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              menuOptions={menuOptions}
            />
            <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto bg-content md:pr-[var(--ticket-panel,0px)]">
              {children}
            </main>
          </div>
        </div>

        {paletteOpen ? (
          <CommandPalette open onClose={() => setPaletteOpen(false)} explorer={explorer} onToggleSidebar={toggle} onShowHelp={() => setHelpOpen(true)} />
        ) : null}
        {helpOpen ? <ShortcutHelp open onClose={() => setHelpOpen(false)} /> : null}
        <Dialog open={drawer} onClose={() => setDrawer(false)} title={t.shell.sidebar} hideTitle placement="left" className="md:hidden">
          <SidebarContent collapsed={false} explorer={explorer} unread={unread} />
        </Dialog>
      </ToastProvider>
      </PrefsProvider>
      </QueryProvider>
    </ShellProvider>
  );
}

function SidebarContent({ collapsed, explorer, unread, onToggle }: { collapsed: boolean; explorer: ExplorerData; unread: number; onToggle?: () => void }) {
  const t = useT(MESSAGES);
  const shell = useShell();
  const pathname = usePathname();
  const home = `/${shell.slug}`;
  const shortcut = useShortcutLabel();

  const me = `${home}/me`;
  // Personal list (ADR 023): the layout makes it on first use; /personal is the fallback.
  const personal = shell.personalKey ? `${home}/p/${shell.personalKey}` : `${home}/personal`;
  const inbox = `${home}/inbox`;
  const dashboard = `${home}/dashboard`;
  // Order wished by the owner (2026-11-18); everything else lives under Einstellungen.
  const nav: Array<{ href: string; label: string; icon: ReactNode; active: boolean; badge?: number; aria?: string }> = [
    { href: home, label: t.shell.overview, icon: <Home />, active: pathname === home },
    { href: dashboard, label: t.shell.pages.dashboard, icon: <Chart />, active: pathname === dashboard },
    { href: me, label: t.me.title, icon: <CheckSquare />, active: pathname === me },
    { href: personal, label: t.me.personal, icon: <Lock />, active: pathname === personal || pathname.startsWith(`${personal}/`), aria: `${t.me.personal} (${t.me.personalHint})` },
    { href: inbox, label: t.inbox.title, icon: <InboxIcon />, active: pathname === inbox, badge: unread, aria: t.inbox.navLabel(unread) },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-12 shrink-0 items-center gap-2 border-b border-border", collapsed ? "justify-center" : "px-4")}>
        <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: shell.workspaceColor }} />
        {!collapsed ? <span className="truncate font-semibold">{shell.workspaceName}</span> : <span className="sr-only">{shell.workspaceName}</span>}
      </div>

      <nav aria-label={t.common.mainNav} className="flex flex-col gap-0.5 p-2">
        {nav.map((item) =>
          collapsed ? (
            <Tooltip key={item.href} content={item.label} side="bottom">
              <Link
                href={item.href}
                aria-label={item.aria ?? item.label}
                aria-current={item.active ? "page" : undefined}
                className={cn("relative flex size-10 items-center justify-center rounded-[var(--radius-badge)]", item.active ? "bg-content text-accent-strong shadow-[inset_3px_0_0_var(--accent)]" : "text-muted hover:bg-hover hover:text-text")}
              >
                {item.icon}
                {item.badge ? <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent" /> : null}
              </Link>
            </Tooltip>
          ) : (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.aria}
              aria-current={item.active ? "page" : undefined}
              className={cn(
                "group flex h-8 items-center gap-2 rounded-[var(--radius-badge)] px-2 text-sm",
                // Active item as in emuchat: content background, accent bar, strong accent text.
                item.active ? "bg-content font-semibold text-accent-strong shadow-[inset_3px_0_0_var(--accent)]" : "text-secondary hover:bg-hover hover:text-text",
              )}
            >
              <span className={item.active ? "text-accent-strong" : "text-muted"}>{item.icon}</span>
              {item.label}
              {item.badge ? <span aria-hidden className="ml-auto rounded-full bg-accent px-1.5 text-[11px] font-medium text-accent-contrast tabular-nums">{item.badge}</span> : null}
            </Link>
          ),
        )}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border p-2">
        {collapsed ? <CollapsedProjects explorer={explorer} /> : <Explorer data={explorer} />}
      </div>

      {onToggle ? (
        <div className={cn("border-t border-border p-2", collapsed && "flex justify-center")}>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-keyshortcuts="Meta+B Control+B"
            aria-label={collapsed ? t.shell.expand : t.shell.collapse}
            className={cn("flex items-center gap-2 rounded-[var(--radius-badge)] text-[13px] text-muted hover:bg-hover hover:text-text", collapsed ? "size-10 justify-center" : "h-8 w-full px-2")}
          >
            <SidebarIcon />
            {!collapsed ? (
              <>
                {t.shell.collapse}
                <kbd className="ml-auto font-mono text-xs">{shortcut}</kbd>
              </>
            ) : null}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function CollapsedProjects({ explorer }: { explorer: ExplorerData }) {
  const shell = useShell();
  const pathname = usePathname();
  const ordered = [
    ...explorer.favorites.map((id) => explorer.projects.find((p) => p.id === id)).filter(Boolean),
    ...explorer.projects.filter((p) => !explorer.favorites.includes(p.id)),
  ] as ExplorerData["projects"];
  return (
    <ul className="flex flex-col items-center gap-1">
      {ordered.map((p) => {
        const href = `/${shell.slug}/p/${p.key}`;
        return (
          <li key={p.id}>
            <Tooltip content={p.name} side="bottom">
              <Link
                href={projectHref(shell, p.key)}
                aria-label={p.name}
                aria-current={pathname.startsWith(href) ? "page" : undefined}
                className={cn("flex size-10 items-center justify-center rounded-[var(--radius-badge)]", pathname.startsWith(href) ? "bg-content shadow-[inset_3px_0_0_var(--accent)]" : "hover:bg-hover")}
              >
                {p.icon ? <span aria-hidden>{p.icon}</span> : <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: p.color }} />}
              </Link>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

function Topbar({
  user,
  explorer,
  onOpenDrawer,
  onOpenPalette,
  menuOptions,
}: {
  user: Props["user"];
  explorer: ExplorerData;
  onOpenDrawer: () => void;
  onOpenPalette: () => void;
  menuOptions: PersonalMenuOptions;
}) {
  const t = useT(MESSAGES);
  const menu = usePersonalMenu(menuOptions);
  const locale = useLocale();
  const crumbs = useBreadcrumb(explorer);
  const shortcutK = useShortcutLabel().replace("B", "K");

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-content px-3 md:px-4">
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label={t.shell.openMenu}
        className="flex size-8 items-center justify-center rounded-[var(--radius-badge)] text-muted hover:bg-hover md:hidden"
      >
        <Menu />
      </button>
      <nav aria-label={t.shell.breadcrumb} className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
          {crumbs.map((c, i) => (
            <li key={`${i}-${c.label}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <span aria-hidden className="text-muted">/</span> : null}
              {c.href && i < crumbs.length - 1 ? (
                <Link href={c.href} className="truncate text-muted hover:text-text">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={i === crumbs.length - 1 ? "page" : undefined} className={cn("truncate", i === crumbs.length - 1 ? "font-medium" : "text-muted")}>
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <button
        type="button"
        onClick={onOpenPalette}
        aria-keyshortcuts="Meta+K Control+K"
        className="flex h-8 items-center gap-2 rounded-[var(--radius-field)] border border-border px-2.5 text-[13px] text-muted hover:bg-hover hover:text-text sm:min-w-56"
      >
        <Search size={14} />
        <span>{t.shell.search}</span>
        <kbd className="ml-auto hidden rounded border border-border-subtle px-1 font-mono text-[11px] sm:inline">{shortcutK}</kbd>
      </button>
      <LanguageToggle locale={locale} label={t.common.language} />
      {/* On phones the rail is hidden: the same personal menu sits behind the avatar here. */}
      <Dropdown
        align="end"
        className="md:hidden"
        trigger={<Avatar user={user} size="sm" />}
        triggerLabel={t.shell.userMenu(user.name)}
        triggerClassName="flex size-8 items-center justify-center rounded-full hover:ring-2 hover:ring-border"
        items={menu}
      />
    </header>
  );
}

type Crumb = { label: string; href?: string };

function useBreadcrumb(explorer: ExplorerData): Crumb[] {
  const t = useT(MESSAGES);
  const shell = useShell();
  const pathname = usePathname();
  const base = `/${shell.slug}`;
  const crumbs: Crumb[] = [{ label: shell.workspaceName, href: base }];
  const rest = pathname.slice(base.length).split("/").filter(Boolean);

  if (rest[0] === "p" && rest[1]) {
    const project = explorer.projects.find((p) => p.key === decodeURIComponent(rest[1]!));
    const folder = project?.folderId ? explorer.folders.find((f) => f.id === project.folderId) : undefined;
    if (folder) crumbs.push({ label: folder.name });
    crumbs.push({ label: project?.name ?? rest[1]!, href: `${base}/p/${rest[1]}` });
    if (rest[2] === "settings") crumbs.push({ label: t.explorer.settings });
  } else if (rest[0] === "me") {
    crumbs.push({ label: t.me.title });
  } else if (rest[0] === "inbox") {
    crumbs.push({ label: t.inbox.title });
  } else if (rest[0] === "dashboard") {
    crumbs.push({ label: t.shell.pages.dashboard });
  } else if (rest[0] === "settings" && rest[1] === "members") {
    crumbs.push({ label: t.shell.pages.members });
  } else if (rest[0] === "settings" && rest[1] === "account") {
    crumbs.push({ label: t.shell.pages.account });
  } else if (rest[0] === "settings" && rest[1] === "profile") {
    crumbs.push({ label: t.shell.pages.profile });
  } else if (rest[0] === "settings" && rest[1] === "preferences") {
    crumbs.push({ label: t.shell.pages.preferences });
  } else if (rest[0] === "settings" && rest[1] === "claude") {
    crumbs.push({ label: t.shell.pages.claude });
  } else if (rest[0] === "settings" && rest[1] === "data") {
    crumbs.push({ label: t.shell.pages.data });
  } else if (rest[0] === "settings" && rest[1] === "integrations") {
    crumbs.push({ label: t.shell.pages.integrations });
  } else if (rest[0] === "settings" && rest[1] === "tags") {
    crumbs.push({ label: t.shell.pages.labels });
  } else if (rest.length === 0) {
    crumbs.push({ label: t.shell.overview });
  }
  return crumbs;
}
