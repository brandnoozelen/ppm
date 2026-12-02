"use client";

import { createContext, useContext } from "react";
import type { LabelRow } from "@/db/queries/labels";
import type { FieldDef } from "@/lib/custom-fields";
import type { MemberOption } from "@/db/queries/tickets";
import type { StatusOption } from "./list-model";

export type ProjectInfo = {
  workspaceId: string;
  slug: string;
  project: { id: string; key: string; name: string; color: string; icon?: string | null };
  statuses: StatusOption[];
  members: MemberOption[];
  labels: LabelRow[];
  /** Custom fields that apply to this space (ADR 017). */
  fields: FieldDef[];
  /** Folders and lists of this space (ADR 018), in sidebar order. */
  spaceFolders: Array<{ id: string; name: string; isTemplate?: boolean }>;
  lists: Array<{ id: string; name: string; folderId: string | null }>;
  /** Columns of the ClickUp list views by list or space id (feedback 2026-12-01); only views that have some. */
  viewColumns?: Record<string, { columns: string[]; widths: Record<string, number> }>;
  currentUserId: string;
  /** Person groups of the workspace (ADR 024); empty in a personal list. */
  groups: GroupOption[];
};

export type GroupOption = { id: string; name: string; color: string; memberIds: string[] };

const Ctx = createContext<ProjectInfo | null>(null);
export const ProjectInfoProvider = Ctx.Provider;

export function useProjectInfo(): ProjectInfo {
  const v = useContext(Ctx);
  if (!v) throw new Error("useProjectInfo outside of the project view");
  return v;
}
