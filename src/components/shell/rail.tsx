"use client";

// Workspace rail on the far left (like emuchat): the workspace, and at the bottom the gear menu
// (profile, security, settings and the rest of the personal menu) and the person's picture, which
// opens the profile. Desktop only – on phones the same menu sits behind the avatar in the top bar.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "@/app/actions/sign-out";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown, type DropdownItem } from "@/components/ui/dropdown";
import { Person, Settings, Shield } from "@/components/ui/icons";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/client";
import { useShell } from "./shell-context";
import deCommand from "@/lib/i18n/de/command";
import deCommon from "@/lib/i18n/de/common";
import deLegal from "@/lib/i18n/de/legal";
import deShell from "@/lib/i18n/de/shell";

const MESSAGES = { command: deCommand, common: deCommon, legal: deLegal, shell: deShell };

type User = { id: string; name: string; image?: string | null };

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? words[0]?.[1] ?? "")).toUpperCase() || "?";
}

export type PersonalMenuOptions = { confetti: boolean; onToggleConfetti: () => void; onShowHelp: () => void };

/** The personal menu – the gear in the rail and the avatar in the top bar on phones. */
export function usePersonalMenu({ confetti, onToggleConfetti, onShowHelp }: PersonalMenuOptions): DropdownItem[] {
  const t = useT(MESSAGES);
  const shell = useShell();
  const router = useRouter();
  const go = (path: string) => () => router.push(`/${shell.slug}${path}`);
  return [
    { label: t.shell.pages.profile, icon: <Person size={14} />, onSelect: go("/settings/profile") },
    { label: t.shell.pages.account, icon: <Shield size={14} />, onSelect: go("/settings/account") },
    { label: t.shell.pages.preferences, icon: <Settings size={14} />, onSelect: go("/settings/preferences") },
    ...(shell.canAdmin ? [{ label: t.shell.pages.members, onSelect: go("/settings/members") }] : []),
    ...(shell.isSuperadmin ? [{ label: t.shell.pages.admin, onSelect: () => router.push("/admin") }] : []),
    { label: t.shell.pages.claude, onSelect: go("/settings/claude") },
    { label: t.shell.switchWorkspace, onSelect: () => router.push("/start") },
    { label: confetti ? t.shell.confettiOff : t.shell.confettiOn, onSelect: onToggleConfetti },
    { label: t.command.shortcuts, onSelect: onShowHelp },
    { label: t.common.signOut, onSelect: () => void signOut() },
    // Ours, or the company instance's own pages (opened in a new tab).
    ...shell.legalLinks.map((l) => ({
      label: t.legal[l.key],
      onSelect: () => (l.external ? window.open(l.href, "_blank", "noopener,noreferrer") : router.push(l.href)),
    })),
  ];
}

export function Rail({ user, menuOptions }: { user: User; menuOptions: PersonalMenuOptions }) {
  const t = useT(MESSAGES);
  const menu = usePersonalMenu(menuOptions);
  const shell = useShell();
  const pathname = usePathname();
  const home = `/${shell.slug}`;
  const profile = `${home}/settings/profile`;
  return (
    <nav aria-label={t.shell.rail} className="hidden w-14 shrink-0 flex-col items-center gap-2 bg-rail py-3 md:flex">
      <Tooltip content={shell.workspaceName} side="bottom">
        <Link
          href={home}
          aria-label={shell.workspaceName}
          aria-current={pathname === home ? "page" : undefined}
          className="flex size-10 items-center justify-center rounded-[var(--radius-card)] border-2 border-accent bg-content text-sm font-bold text-accent-strong"
        >
          {initials(shell.workspaceName)}
        </Link>
      </Tooltip>
      <div className="mt-auto flex flex-col items-center gap-2">
        <Dropdown
          placement="beside"
          trigger={<Settings />}
          triggerLabel={t.shell.userMenu(user.name)}
          triggerClassName="flex size-10 items-center justify-center rounded-[var(--radius-card)] text-rail-muted hover:bg-rail-hover hover:text-rail-fg aria-expanded:bg-rail-hover aria-expanded:text-rail-fg"
          items={menu}
        />
        <Tooltip content={t.shell.pages.profile} side="bottom">
          <Link
            href={profile}
            aria-label={t.shell.profileOf(user.name)}
            aria-current={pathname === profile ? "page" : undefined}
            className={cn("flex size-10 items-center justify-center rounded-full", pathname === profile ? "ring-2 ring-accent" : "hover:ring-2 hover:ring-rail-hover")}
          >
            <Avatar user={user} size="lg" />
          </Link>
        </Tooltip>
      </div>
    </nav>
  );
}
