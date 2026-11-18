import "server-only";
import { DEFAULT_TICKET_VIEW, isTicketView, type TicketView } from "@/lib/ticket-view";
import { isThemeColors, type ThemeColors } from "@/lib/theme";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { folder, project, status, ticket, userPref } from "@/db/schema";

export type ExplorerFolder = { id: string; name: string; sort: string };
export type ExplorerProject = {
  id: string;
  name: string;
  key: string;
  color: string;
  icon: string | null;
  folderId: string | null;
  sort: string;
  openCount: number;
};
export type Prefs = { sidebarCollapsed: boolean; expandedFolders: string[]; favorites: string[]; theme: "system" | "light" | "dark"; confetti: boolean; defaultView: "list" | "board"; hiddenColumns: string[]; ticketView: TicketView; ticketPanelWidth: number | null; themeColors: ThemeColors | null };

// Without a stored choice project links open the list, as before the wizard (ADR 006).
export const DEFAULT_PREFS: Prefs = { sidebarCollapsed: false, expandedFolders: [], favorites: [], theme: "system", confetti: true, defaultView: "list", hiddenColumns: [], ticketView: DEFAULT_TICKET_VIEW, ticketPanelWidth: null, themeColors: null };

export async function getExplorer(workspaceId: string, userId: string) {
  const [folders, projects, prefs] = await Promise.all([
    db
      .select({ id: folder.id, name: folder.name, sort: folder.sort })
      .from(folder)
      .where(eq(folder.workspaceId, workspaceId))
      .orderBy(asc(folder.sort)),
    db
      .select({
        id: project.id,
        name: project.name,
        key: project.key,
        color: project.color,
        icon: project.icon,
        folderId: project.folderId,
        sort: project.sort,
        // Open = not in a "done" status.
        openCount: sql<number>`count(${ticket.id}) filter (where ${status.category} <> 'done')`.mapWith(Number),
      })
      .from(project)
      .leftJoin(ticket, and(eq(ticket.projectId, project.id), eq(ticket.workspaceId, workspaceId)))
      .leftJoin(status, eq(status.id, ticket.statusId))
      .where(and(eq(project.workspaceId, workspaceId), isNull(project.archivedAt)))
      .groupBy(project.id)
      .orderBy(asc(project.sort)),
    getPrefs(workspaceId, userId),
  ]);
  return { folders, projects, prefs };
}

export async function getPrefs(workspaceId: string, userId: string): Promise<Prefs> {
  const [row] = await db
    .select({
      sidebarCollapsed: userPref.sidebarCollapsed,
      expandedFolders: userPref.expandedFolders,
      favorites: userPref.favorites,
      theme: userPref.theme,
      confetti: userPref.confetti,
      defaultView: userPref.defaultView,
      hiddenColumns: userPref.hiddenColumns,
      ticketView: userPref.ticketView,
      ticketPanelWidth: userPref.ticketPanelWidth,
      themeColors: userPref.themeColors,
    })
    .from(userPref)
    .where(and(eq(userPref.workspaceId, workspaceId), eq(userPref.userId, userId)))
    .limit(1);
  return row
    ? {
        ...row,
        defaultView: row.defaultView === "board" ? "board" : "list",
        ticketView: isTicketView(row.ticketView) ? row.ticketView : DEFAULT_TICKET_VIEW,
        themeColors: isThemeColors(row.themeColors) ? row.themeColors : null,
      }
    : DEFAULT_PREFS;
}

export async function updatePrefs(workspaceId: string, userId: string, patch: Partial<Prefs>) {
  await db
    .insert(userPref)
    .values({ workspaceId, userId, ...DEFAULT_PREFS, ...patch })
    .onConflictDoUpdate({ target: [userPref.userId, userPref.workspaceId], set: patch });
}

/** Last sort key among siblings (root or folder) – new items go to the end. */
export async function lastProjectSort(workspaceId: string, folderId: string | null) {
  const [row] = await db
    .select({ sort: project.sort })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), folderId ? eq(project.folderId, folderId) : isNull(project.folderId)))
    .orderBy(sql`${project.sort} desc`)
    .limit(1);
  return row?.sort ?? null;
}

export async function lastFolderSort(workspaceId: string) {
  const [row] = await db
    .select({ sort: folder.sort })
    .from(folder)
    .where(eq(folder.workspaceId, workspaceId))
    .orderBy(sql`${folder.sort} desc`)
    .limit(1);
  return row?.sort ?? null;
}

