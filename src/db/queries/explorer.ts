import "server-only";
import { cleanListLayout, EMPTY_LIST_LAYOUT, type ListLayout } from "@/lib/list-layout";
import { DEFAULT_TICKET_VIEW, isTicketView, type TicketView } from "@/lib/ticket-view";
import { isThemeColors, type ThemeColors } from "@/lib/theme";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { folder, project, status, ticket, userPref } from "@/db/schema";
import { listStructure, openCountsByList } from "@/db/queries/lists";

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
export type Prefs = { sidebarCollapsed: boolean; expandedFolders: string[]; favorites: string[]; theme: "system" | "light" | "dark"; confetti: boolean; defaultView: "list" | "board"; hiddenColumns: string[]; ticketView: TicketView; ticketPanelWidth: number | null; ticketSideWidth: number | null; sidebarWidth: number | null; themeColors: ThemeColors | null; listLayout: ListLayout };

// Without a stored choice project links open the list, as before the wizard (ADR 006).
export const DEFAULT_PREFS: Prefs = { sidebarCollapsed: false, expandedFolders: [], favorites: [], theme: "system", confetti: true, defaultView: "list", hiddenColumns: ["key"], ticketView: DEFAULT_TICKET_VIEW, ticketPanelWidth: null, ticketSideWidth: null, sidebarWidth: null, themeColors: null, listLayout: EMPTY_LIST_LAYOUT };

export type ExplorerSpaceFolder = { id: string; projectId: string; name: string; sort: string };
export type ExplorerList = { id: string; projectId: string; folderId: string | null; name: string; sort: string; openCount: number };

export async function getExplorer(workspaceId: string, userId: string) {
  const [folders, projects, prefs, structure, listCounts] = await Promise.all([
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
      // Personal lists (ADR 023) are not part of the tree – the owner reaches theirs via "Persönliche Liste".
      .where(and(eq(project.workspaceId, workspaceId), isNull(project.archivedAt), isNull(project.ownerUserId)))
      .groupBy(project.id)
      .orderBy(asc(project.sort)),
    getPrefs(workspaceId, userId),
    listStructure(workspaceId),
    openCountsByList(workspaceId),
  ]);
  // Folders and lists inside the spaces (ADR 018).
  const spaceFolders: ExplorerSpaceFolder[] = structure.folders;
  const lists: ExplorerList[] = structure.lists.map((l) => ({ ...l, openCount: listCounts.get(l.id) ?? 0 }));
  return { folders, projects, prefs, spaceFolders, lists };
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
      ticketSideWidth: userPref.ticketSideWidth,
      sidebarWidth: userPref.sidebarWidth,
      themeColors: userPref.themeColors,
      listLayout: userPref.listLayout,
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
        listLayout: cleanListLayout(row.listLayout),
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

