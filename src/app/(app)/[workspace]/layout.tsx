import type { Metadata } from "next";
import { PANEL_DEFAULT, SIDE_DEFAULT } from "@/lib/ticket-view";
import { SIDEBAR_DEFAULT } from "@/lib/sidebar-width";
import { DEFAULT_COLORS, isThemeColors, sameColors, themeCss } from "@/lib/theme";
import { redirect } from "next/navigation";
import { SetupBanner } from "@/components/onboarding/setup-banner";
import { AppShell } from "@/components/shell/app-shell";
import { cleanHiddenColumns } from "@/components/tickets/list-columns";
import { isSuperadminEmail } from "@/lib/superadmin";
import { LEGAL_LINKS } from "@/lib/site";
import { getExplorer } from "@/db/queries/explorer";
import { ensurePersonalList } from "@/db/queries/personal";
import { getLocale, getT } from "@/lib/i18n/server";
import { getNotificationPrefs, unreadCount } from "@/db/queries/notifications";
import { hasRole, requireMember } from "@/lib/authz";
import { NOINDEX_ROBOTS } from "@/lib/indexing";

// Workspaces are never indexed (header: src/proxy.ts).
export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

type Props = { children: React.ReactNode; params: Promise<{ workspace: string }> };

export default async function WorkspaceLayout({ children, params }: Props) {
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  // Not onboarded yet (new owner, invited or auto-joined person): the wizard comes first (ADR 006).
  if (!ctx.onboardedAt) redirect("/onboarding");
  const [{ folders, projects, prefs, spaceFolders, lists }, unread, notifyPrefs, personalKey] = await Promise.all([
    getExplorer(ctx.workspace.id, ctx.user.id),
    unreadCount(ctx.workspace.id, ctx.user.id),
    getNotificationPrefs(ctx.workspace.id, ctx.user.id),
    // Personal list (ADR 023): made on first use, so the navigation always links straight to it.
    Promise.all([getT(), getLocale()]).then(([t, locale]) => ensurePersonalList(ctx.workspace.id, ctx.user.id, t.me.personal, locale)),
  ]);

  // Own colors, else the workspace default; nothing extra for the built-in theme (ADR 014).
  const colors = prefs.themeColors ?? (isThemeColors(ctx.workspace.themeColors) ? ctx.workspace.themeColors : null);
  const css = colors && !sameColors(colors, DEFAULT_COLORS) ? themeCss(colors) : "";

  return (
    <>
    {css ? <style>{css}</style> : null}
    <AppShell
      shell={{
        workspaceId: ctx.workspace.id,
        slug: ctx.workspace.slug,
        workspaceName: ctx.workspace.name,
        workspaceColor: ctx.workspace.color,
        canAdmin: hasRole(ctx, "admin"),
        isSuperadmin: isSuperadminEmail(ctx.user.email),
        defaultView: prefs.defaultView,
        legalLinks: LEGAL_LINKS,
        personalKey,
      }}
      user={{ id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, image: ctx.user.image }}
      explorer={{
        folders,
        projects,
        // Drop ids of deleted/archived items so they never resurface.
        // Open groups, spaces and folders inside spaces share one list (ADR 018).
        expandedFolders: prefs.expandedFolders.filter((id) => folders.some((f) => f.id === id) || projects.some((p) => p.id === id) || spaceFolders.some((f) => f.id === id)),
        favorites: prefs.favorites.filter((id) => projects.some((p) => p.id === id)),
        spaceFolders,
        lists,
      }}
      initialCollapsed={prefs.sidebarCollapsed}
      initialConfetti={prefs.confetti}
      initialHiddenColumns={cleanHiddenColumns(prefs.hiddenColumns)}
      initialTicketView={prefs.ticketView}
      initialTicketPanelWidth={prefs.ticketPanelWidth ?? PANEL_DEFAULT}
      initialTicketSideWidth={prefs.ticketSideWidth ?? SIDE_DEFAULT}
      initialSidebarWidth={prefs.sidebarWidth ?? SIDEBAR_DEFAULT}
      initialListLayout={prefs.listLayout}
      unread={unread}
      desktopNotifications={notifyPrefs.desktop}
    >
      {ctx.membership.role === "owner" && !ctx.workspace.onboardingCompletedAt ? <SetupBanner /> : null}
      {children}
    </AppShell>
    </>
  );
}
